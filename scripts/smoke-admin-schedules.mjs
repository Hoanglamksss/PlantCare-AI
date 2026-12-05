import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const origin = new URL(process.argv[2] ?? 'http://localhost:8080').origin;
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname), 'Chỉ kiểm thử trên môi trường local.');
const marker = `smoke-admin-schedules-${randomUUID()}`;

function inBackend(code, args = []) {
  return execFileSync('docker', ['compose', 'exec', '-T', 'backend', '/usr/local/bin/plantcare-entrypoint',
    'node', '--input-type=module', '-', ...args], {
    cwd: project, input: code, encoding: 'utf8', timeout: 30_000, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}

function database(sql, params = []) {
  const code = `import { Client } from 'pg';
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    try {
      await client.connect();
      const result = await client.query(${JSON.stringify(sql)}, ${JSON.stringify(params)});
      console.log(JSON.stringify({ rows: result.rows, rowCount: result.rowCount }));
    } catch { console.error('Fixture database operation failed.'); process.exitCode = 1; }
    finally { await client.end(); }`;
  return JSON.parse(inBackend(code));
}

async function request(path, status, { method = 'GET', body, session } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.accessToken}`;
  const response = await fetch(`${origin}/api/v1${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, status, `${method} ${path} phải trả ${status}`);
  return response.status === 204 ? null : response.json();
}

async function account(name) {
  const accessToken = process.env[`SUPABASE_TEST_${name}_ACCESS_TOKEN`];
  assert.ok(accessToken, `Thiếu SUPABASE_TEST_${name}_ACCESS_TOKEN.`);
  const session = { accessToken };
  const { user } = await request('/auth/me', 200, { session });
  return { session, id: user.id, role: user.role };
}

function runWorker() {
  inBackend(`import { Pool } from 'pg';
    import { processDueSchedules } from './dist/modules/schedules/worker.js';
    const pool = new Pool({connectionString:process.env.DATABASE_URL,max:2});
    try { await Promise.all([processDueSchedules(pool),processDueSchedules(pool)]); }
    finally { await pool.end(); }`);
}

async function createPlant(account) {
  return request('/plants', 201, { method: 'POST', session: account.session,
    body: { speciesCode: 'tomato', nickname: 'Cà chua kiểm thử lịch' } });
}

  const admin = await account('ADMIN');
  const owner = await account('OWNER');
  const visitor = await account('VISITOR');
  assert.equal(admin.role, 'admin');
  assert.notEqual(owner.role, 'admin');
  await request('/admin/accounts', 401);
  await request('/admin/accounts', 403, { session: owner.session });
  await request('/admin/posts', 403, { session: owner.session });
  const accounts = await request('/admin/accounts?limit=1', 200, { session: admin.session });
  assert.equal(accounts.items.length, 1);

  const plant = await createPlant(owner);
  const foreignPlant = await createPlant(visitor);
  const post = await request('/community/posts', 201, { method: 'POST', session: owner.session,
    body: { plantId: plant.id, title: `${marker} bài đăng`, note: 'Nội dung kiểm thử kiểm duyệt', happenedAt: new Date().toISOString() } });
  await request(`/community/posts/${post.id}`, 200, { session: visitor.session });
  const adminPosts = await request(`/admin/posts?search=${marker}`, 200, { session: admin.session });
  assert.ok(adminPosts.items.some(item => item.id === post.id));
  await request(`/admin/posts/${post.id}`, 200, { method: 'PATCH', body: { hidden: true }, session: admin.session });
  await request(`/community/posts/${post.id}`, 404, { session: visitor.session });
  assert.equal((await request(`/community/posts/${post.id}`, 200, { session: owner.session })).moderationHidden, true);
  await request(`/community/posts/${post.id}`, 200, { method: 'PATCH', body: { note: 'Sửa nội dung vẫn chờ kiểm duyệt' }, session: owner.session });
  await request(`/community/posts/${post.id}`, 404, { session: visitor.session });
  await request(`/admin/posts/${post.id}`, 200, { method: 'PATCH', body: { hidden: false }, session: admin.session });
  await request(`/community/posts/${post.id}`, 200, { session: visitor.session });

  const rule = { plantId: plant.id, activity: 'watering', title: 'Lịch kiểm thử', startDate: '2028-01-31', time: '08:15',
    recurrence: 'monthly', interval: 1, active: true, clientId: randomUUID() };
  await request('/schedules', 401);
  const created = await request('/schedules', 201, { method: 'POST', body: rule, session: owner.session });
  assert.equal(created.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal((await request('/schedules', 200, { method: 'POST', body: rule, session: owner.session })).id, created.id);
  await request('/schedules', 404, { method: 'POST', body: { ...rule, clientId: randomUUID(), plantId: foreignPlant.id }, session: owner.session });
  await request(`/schedules/${created.id}`, 404, { method: 'PATCH', body: { active: false }, session: visitor.session });
  await request(`/schedules/${created.id}`, 404, { method: 'DELETE', session: visitor.session });
  assert.equal((await request(`/schedules/${created.id}`, 200, { method: 'PATCH', body: { active: false }, session: owner.session })).nextRunAt, null);
  await request(`/schedules/${created.id}`, 200, { method: 'PATCH', body: { active: true, title: 'Lịch đã sửa' }, session: owner.session });
  const range='/tasks?from=2028-02-01&to=2028-03-01';
  const leapDay=(await request(range,200,{session:owner.session})).items.find(t=>t.id===created.id);
  assert.equal(leapDay.date,'2028-02-29');
  const occurrence=`/tasks/${created.id}/occurrences/2028-02-29`;
  await request(occurrence,404,{method:'PUT',session:visitor.session,body:{status:'done'}});
  for(const status of ['done','skipped','pending']){
    await request(occurrence,200,{method:'PUT',session:owner.session,body:{status}});
    assert.equal((await request(range,200,{session:owner.session})).items.find(t=>t.id===created.id).status,status);
  }
  for(const member of [owner,visitor]) await request('/notifications/read-all',200,{method:'PATCH',body:{},session:member.session});
  const onceRule = { ...rule, clientId: randomUUID(), recurrence: 'once', startDate: '2001-01-01' };
  const due = await request('/schedules', 201, { method: 'POST', body: onceRule, session: owner.session });
  const otherDue = await request('/schedules', 201, { method: 'POST', body: { ...onceRule, clientId: randomUUID(), plantId: foreignPlant.id }, session: visitor.session });
  runWorker();
  runWorker();
  const notifications = await request('/notifications', 200, { session: owner.session });
  assert.equal(notifications.items.filter(item=>item.category==='schedule').length, 1);
  assert.equal(notifications.unreadCount, 1);
  const notification = notifications.items[0];
  assert.equal(notification.plantId, plant.id);
  await request(`/notifications/${notification.id}/read`, 404, { method: 'PATCH', body: {}, session: visitor.session });
  assert.equal((await request('/notifications/read-all', 200, { method: 'PATCH', body: {}, session: owner.session })).updated, 1);
  assert.equal((await request('/notifications', 200, { session: visitor.session })).unreadCount, 1);
  assert.equal((await request('/notifications/read-all', 200, { method: 'PATCH', body: {}, session: owner.session })).updated, 0);
  assert.equal(database('SELECT count(*)::int AS count FROM notifications WHERE lich_id = $1', [due.id]).rows[0].count, 1);
  assert.equal(database('SELECT dang_bat FROM care_schedules WHERE id = $1', [due.id]).rows[0].dang_bat, false);
  assert.equal((await request('/notifications', 200, { session: owner.session })).items[0].readAt !== null, true);
  await request(`/schedules/${created.id}`, 204, { method: 'DELETE', session: owner.session });
  await request('/schedules', 410, { method: 'POST', body: rule, session: owner.session });
  assert.equal((await request('/schedules', 200, { session: owner.session })).items.some(item => item.id === created.id), false);
  assert.equal(database('SELECT count(*)::int AS count FROM notifications WHERE lich_id = $1', [otherDue.id]).rows[0].count, 1);

  inBackend(`import assert from 'node:assert/strict';
    import { nextOccurrence } from './dist/modules/schedules/recurrence.js';
    const rule={startDate:'2028-01-31',time:'08:15',recurrence:'monthly',interval:1};
    assert.equal(nextOccurrence(rule,new Date('2028-02-01T00:00:00Z')).toISOString(),'2028-02-29T01:15:00.000Z');
    assert.equal(nextOccurrence(rule,new Date('2028-03-01T00:00:00Z')).toISOString(),'2028-03-31T01:15:00.000Z');`);

  console.log('Đạt kiểm thử Admin, phân quyền, kiểm duyệt bài, lịch máy chủ, chống trùng thông báo, trạng thái đã đọc và tháng nhuận.');
