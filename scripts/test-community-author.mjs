import assert from 'node:assert/strict';
import test from 'node:test';
import { postResponse } from '../backend/dist/modules/community/social-core.js';
import { commentResponse } from '../backend/dist/modules/community/comments.js';
import { createCommunityRouter, legacyCommentResponse, legacyPlantResponse } from '../backend/dist/modules/community/router.js';

const ownerId = '11111111-1111-4111-8111-111111111111';
const postId = '22222222-2222-4222-8222-222222222222';
const commentId = '33333333-3333-4333-8333-333333333333';
const alias = () => 'Người trồng FIXTURE';
const base = {
  id: postId, plantId: postId, title: 'Fixture post', note: 'Fixture note', caption: 'Fixture caption',
  happenedAt: new Date('2026-12-01T00:00:00Z'), createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'), authorId: ownerId, authorDisplayName: '  Vườn thử nghiệm  ',
  isOwner: false, includeHistory: false, isPublished: true, moderationHidden: false,
  speciesCode: 'basil', speciesName: 'Húng quế', archived: false, photoIds: [],
  reactions: { heart: 0, cry: 0, laugh: 0 }, myReaction: null, commentCount: 0, cursor: '1',
};
const comment = {
  id: commentId, postId, parentId: null, authorId: ownerId, authorDisplayName: base.authorDisplayName,
  body: 'Fixture comment', createdAt: base.createdAt, canDelete: false, photoIds: [],
  likeCount: 0, liked: false, replyCount: 0, cursor: '1', moderationHidden: false,
};
const projectors = [
  ['post', row => postResponse(row, alias), base],
  ['comment', row => commentResponse(row, { alias }), comment],
  ['legacy plant', row => legacyPlantResponse(row, alias), base],
  ['legacy comment', row => legacyCommentResponse(row, alias), comment],
];
const privateFields = {
  email: 'private@example.test', phone: '+84000000000', avatarUrl: '/private/avatar',
  displayName: 'Private helper', so_dien_thoai: 'fixture-phone',
};

test('all community author responses prefer the explicit display name and omit internal/contact fields', () => {
  for (const [name, project, row] of projectors) {
    const response = project({ ...row, ...privateFields });
    assert.equal(response.author, 'Vườn thử nghiệm', name);
    for (const field of ['authorId', 'authorDisplayName', 'cursor', ...Object.keys(privateFields)]) {
      assert.equal(field in response, false, `${name} leaked ${field}`);
    }
    assert.equal(JSON.stringify(response).includes(ownerId), false, `${name} leaked owner UUID`);
  }
});

test('missing or whitespace display names use the existing alias without a contact fallback', () => {
  for (const [name, project, row] of projectors) {
    for (const authorDisplayName of [null, undefined, '', ' \t ']) {
      assert.equal(project({ ...row, ...privateFields, authorDisplayName }).author, alias(), name);
    }
  }
});

function routerFixture() {
  const queries = [];
  const pool = {
    async query(sql) {
      queries.push(sql);
      const isComment = sql.includes('author_profile.ten_hien_thi');
      return { rows: [{ ...(isComment ? comment : base) }], rowCount: 1 };
    },
  };
  const noop = (_req, _res, next) => next();
  const router = createCommunityRouter(pool, noop, noop, 'fixture-only-alias-secret');
  return {
    queries,
    async call(path, method, req = {}) {
      const route = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method])?.route;
      assert.ok(route, `missing ${method} ${path}`);
      let output;
      let status = 200;
      await route.stack.at(-1).handle({
        auth: { user: { id: ownerId } }, params: { plantId: postId, postId }, query: {}, ...req,
      }, {
        status(code) { status = code; return this; },
        json(value) { output = value; return this; },
      }, error => { if (error) throw error; });
      return { status, output };
    },
  };
}

for (const path of ['/community/posts', '/community/plants']) {
  test(`${path} reads only the owner's display-name profile field while preserving visibility checks`, async () => {
    const setup = routerFixture();
    const { output } = await setup.call(path, 'get');
    assert.equal(output.items[0].author, 'Vườn thử nghiệm');
    const query = setup.queries.at(-1);
    assert.match(query, /LEFT JOIN account_profiles owner_profile/);
    assert.match(query, /owner_profile\.ten_hien_thi AS "authorDisplayName"/);
    assert.match(query, /owner\.yeu_cau_xoa_luc IS NULL/);
    assert.doesNotMatch(query, /(?:\.email|\.so_dien_thoai|\.avatar)/);
  });
}

for (const path of ['/community/posts/:postId/comments', '/community/plants/:plantId/comments']) {
  test(`${path} uses the comment author's profile name and retains disabled-author filtering`, async () => {
    const setup = routerFixture();
    const { output } = await setup.call(path, 'get');
    assert.equal(output.items[0].author, 'Vườn thử nghiệm');
    const query = setup.queries.at(-1);
    assert.match(query, /LEFT JOIN account_profiles author_profile/);
    assert.match(query, /author_profile\.ten_hien_thi AS "authorDisplayName"/);
    assert.match(query, /author\.yeu_cau_xoa_luc IS NULL/);
  });
}

test('legacy comment creation returns the profile name in the same insert statement', async () => {
  const setup = routerFixture();
  const { status, output } = await setup.call('/community/plants/:plantId/comments', 'post', {
    body: { body: 'Fixture comment' },
  });
  assert.equal(status, 201);
  assert.equal(output.author, 'Vườn thử nghiệm');
  assert.equal('authorDisplayName' in output, false);
  assert.match(setup.queries[0], /inserted AS/);
  assert.match(setup.queries[0], /owner\.yeu_cau_xoa_luc IS NULL/);
});
