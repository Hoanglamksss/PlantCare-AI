const session = [{ bearerAuth: [] }];
const email = { type: 'string', format: 'email', maxLength: 254 };
const displayName = { type: 'string', minLength: 1, maxLength: 80, nullable: true };
const phone = { type: 'string', maxLength: 32, description: 'Số Việt Nam bắt đầu 0 hoặc số quốc tế bắt đầu +.' };
const profile = {
  type: 'object', additionalProperties: false, required: ['email', 'displayName', 'phone', 'avatarUrl'],
  properties: { email, displayName, phone: { ...phone, nullable: true }, avatarUrl: { type: 'string', nullable: true } },
};
const binary = { type: 'string', format: 'binary' };
const json = (schema: object) => ({ 'application/json': { schema } });
const body = (properties: Record<string, object>, required?: string[]) => ({
  required: true,
  content: json({ type: 'object', additionalProperties: false, ...(required ? { required } : {}), properties }),
});
const error = (description: string) => ({ description, content: json({ $ref: '#/components/schemas/Error' }) });
const invalid = error('Dữ liệu hồ sơ không hợp lệ.');
const unauthorized = error('Cần đăng nhập.');
const forbidden = error('Origin không hợp lệ.');
const unavailable = error('Dịch vụ ảnh đại diện đang bận hoặc tạm gián đoạn.');
const profileResult = { description: 'Hồ sơ riêng của tài khoản đang đăng nhập.', content: json(profile) };

export const profilePaths = {
  '/profile/stats':{get:{operationId:'getProfileStats',tags:['Tài khoản'],security:session,responses:{'200':{description:'Số cây đang theo dõi, lần chẩn đoán và bài viết.',content:json({type:'object',properties:Object.fromEntries(['plants','diagnoses','posts'].map(k=>[k,{type:'integer',minimum:0}]))})},'401':unauthorized}}},
  '/profile': {
    delete:{operationId:'deleteMyAccount',summary:'Xóa tài khoản (hiện chưa khả dụng)',tags:['Tài khoản'],security:session,responses:{'410':error('Xóa tài khoản hiện chưa khả dụng.'),'401':unauthorized}},
    get: {
      operationId: 'getProfile', tags: ['Tài khoản'], summary: 'Xem hồ sơ cá nhân', security: session,
      responses: { '200': profileResult, '401': unauthorized },
    },
    patch: {
      operationId: 'updateProfile', tags: ['Tài khoản'], summary: 'Cập nhật tên hiển thị hoặc số điện thoại',
      description: 'Gửi ít nhất một trường. Giá trị null xóa trường tương ứng.',
      security: session,
      requestBody: body({ displayName, phone: { ...phone, nullable: true } }),
      responses: { '200': profileResult, '400': invalid, '401': unauthorized, '403': forbidden },
    },
  },
  '/profile/avatar': {
    get: {
      operationId: 'getProfileAvatar', tags: ['Tài khoản'], summary: 'Xem ảnh đại diện riêng của mình', security: session,
      parameters: [{ name: 'version', in: 'query', schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': { description: 'Ảnh JPEG đã loại bỏ siêu dữ liệu.', content: { 'image/jpeg': { schema: binary } } },
        '400': invalid, '401': unauthorized, '404': error('Không tìm thấy ảnh đại diện.'), '503': unavailable,
      },
    },
    put: {
      operationId: 'putProfileAvatar', tags: ['Tài khoản'], summary: 'Tải lên hoặc thay ảnh đại diện',
      security: session,
      requestBody: {
        required: true,
        content: { 'multipart/form-data': { schema: { type: 'object', required: ['image'], properties: {
          image: { ...binary, description: 'Một ảnh JPEG, PNG hoặc WebP, tối đa 8 MiB và 16 megapixel.' },
        } } } },
      },
      responses: {
        '200': profileResult, '400': invalid, '401': unauthorized, '403': forbidden,
        '413': error('Ảnh vượt giới hạn dung lượng hoặc số điểm ảnh.'),
        '415': error('Cần gửi ảnh dưới dạng multipart/form-data.'),
        '422': error('Không giải mã được ảnh hoặc ảnh nhỏ hơn 80 px mỗi chiều.'),
        '429': error('Vượt giới hạn tải ảnh.'), '503': unavailable,
      },
    },
    delete: {
      operationId: 'deleteProfileAvatar', tags: ['Tài khoản'], summary: 'Xóa ảnh đại diện',
      security: session,
      responses: { '204': { description: 'Đã bỏ ảnh đại diện.' }, '401': unauthorized, '403': forbidden },
    },
  },
};
