const text = { type: 'string' };
const uuid = { ...text, format: 'uuid' };
const boolean = { type: 'boolean' };
const timestamp = { ...text, format: 'date-time' };
const object = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: 'object', properties, required, additionalProperties: false,
});
const json = (schema: object) => ({ 'application/json': { schema } });
const response = (description: string, schema: object) => ({ description, content: json(schema) });
const body = (schema: object) => ({ required: true, content: json(schema) });
const error = (description: string) => response(description, { $ref: '#/components/schemas/Error' });
const operation = (summary: string, operationId: string) => ({
  summary, operationId, tags: ['Lịch và thông báo'], security: [{ bearerAuth: [] }],
});
const common = { '400': error('Dữ liệu không hợp lệ.'), '401': error('Cần đăng nhập.') };
const mutation = { '403': error('Origin không hợp lệ.'), '429': error('Vượt giới hạn thao tác.') };
const origin = { $ref: '#/components/parameters/Origin' };
const parameters = (name: string) => [{ name, in: 'path', required: true, schema: uuid }];
const scheduleProperties = {
  plantId: uuid, activity: { ...text, enum: ['watering', 'fertilizing', 'observation', 'pruning', 'repotting', 'custom','rotation','misting'] },
  title: { ...text, minLength: 1, maxLength: 120 }, startDate: { ...text, format: 'date', pattern: '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' },
  time: { ...text, pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
  recurrence: { ...text, enum: ['once', 'daily', 'weekly', 'monthly'] },
  note: {...text,maxLength:1000}, remindBefore:{type:'integer',enum:[0,5,30,60,1440]},
  interval: { type: 'integer', minimum: 1, maximum: 365 }, active: boolean,
};
const schedule = object({ id: uuid, ...scheduleProperties, nextRunAt: { ...timestamp, nullable: true },
  timezone: { ...text, enum: ['Asia/Ho_Chi_Minh'] } });
const notification = object({ id: uuid, title: text, body: text, category:{...text,enum:['schedule','diagnosis','community','system']}, plantId: {...uuid,nullable:true}, createdAt: timestamp, readAt: { ...timestamp, nullable: true } });
const cursor = { ...text, pattern: '^[1-9][0-9]{0,18}$' };
const page = (item: object, extra: Record<string, object> = {}) => object({
  items: { type: 'array', items: item }, nextCursor: { ...text, nullable: true }, ...extra,
});

const legacyPaths = {
  '/schedules': {
    get: {
      ...operation('Xem lịch chăm sóc của mình', 'listCareSchedules'),
      parameters: [{ name: 'cursor', in: 'query', schema: uuid }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 100 } }],
      responses: { '200': response('Lịch theo mã tăng dần.', page(schedule)), ...common },
    },
    post: {
      ...operation('Tạo lịch chăm sóc trên máy chủ', 'createCareSchedule'), parameters: [origin],
      description: 'Múi giờ Asia/Ho_Chi_Minh (UTC+7). clientId tùy chọn giúp nhập lại lịch cũ an toàn. Lịch tháng giữ ngày gốc và dùng ngày cuối tháng khi cần.',
      requestBody: body(object({ ...scheduleProperties, clientId: uuid }, Object.keys(scheduleProperties).filter(k=>k!=='note' && k!=='remindBefore'))),
      responses: { '201': response('Lịch mới.', schedule), '200': response('Lịch đã có cùng clientId.', schedule), ...common, ...mutation,
        '404': error('Không tìm thấy cây của tài khoản.'), '409': error('Cây đã lưu trữ hoặc đạt giới hạn 500 lịch.'), '410': error('clientId thuộc lịch đã xóa.') },
    },
  },
  '/schedules/{scheduleId}': {
    parameters: parameters('scheduleId'),
    patch: {
      ...operation('Sửa hoặc tạm dừng lịch', 'updateCareSchedule'), parameters: [origin],
      requestBody: body({ ...object(scheduleProperties, []), minProperties: 1 }),
      responses: { '200': response('Lịch đã cập nhật.', schedule), ...common, ...mutation,
        '404': error('Không tìm thấy lịch hoặc cây của mình.'), '409': error('Cây đang lưu trữ.') },
    },
    delete: {
      ...operation('Xóa lịch và dừng nhắc mới', 'deleteCareSchedule'), parameters: [origin],
      responses: { '204': { description: 'Đã xóa lịch, giữ lịch sử thông báo.' }, ...common, ...mutation, '404': error('Không tìm thấy lịch.') },
    },
  },
  '/notifications': {
    get: {
      ...operation('Xem thông báo và số chưa đọc', 'listCareNotifications'),
      parameters: [{ name: 'cursor', in: 'query', schema: cursor }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } }],
      responses: { '200': response('Thông báo mới trước.', page(notification, { unreadCount: { type: 'integer', minimum: 0 } })), ...common },
    },
  },
  '/notifications/read-all': {
    patch: {
      ...operation('Đánh dấu các thông báo là đã đọc', 'readAllCareNotifications'), parameters: [origin], requestBody: body(object({})),
      responses: { '200': response('Số thông báo vừa cập nhật.', object({ updated: { type: 'integer', minimum: 0 } })), ...common, ...mutation },
    },
  },
  '/notifications/{notificationId}/read': {
    parameters: parameters('notificationId'),
    patch: {
      ...operation('Đọc một thông báo của mình', 'readCareNotification'), parameters: [origin], requestBody: body(object({})),
      responses: { '200': response('Thông báo đã đọc.', notification), ...common, ...mutation, '404': error('Không tìm thấy thông báo.') },
    },
  },
};

const day={type:'string',format:'date'};
const state={type:'string',enum:['pending','done','skipped']};
const weatherProvider={...text,enum:['open-meteo','met-no']};
export const schedulePaths = {
  ...legacyPaths,
  '/tasks': {
    post:{...legacyPaths['/schedules'].post,operationId:'createCareTask'},
    get:{...operation('Xem từng lần chăm sóc trong tối đa 62 ngày','listOccurrences'),
      parameters:['from','to'].map(name=>({name,in:'query',required:true,schema:day})),
      responses:{'200':response('Ngày theo giờ Việt Nam.',page(object({...schedule.properties,date:day,status:state,nickname:text}))),...common}},
  },
  '/tasks/{scheduleId}': {
    parameters:parameters('scheduleId'),
    patch:{...legacyPaths['/schedules/{scheduleId}'].patch,operationId:'updateCareTask'},
    delete:{...legacyPaths['/schedules/{scheduleId}'].delete,operationId:'deleteCareTask'},
  },
  '/tasks/{id}/occurrences/{date}': {
    parameters:[...parameters('id'),{name:'date',in:'path',required:true,schema:day}],
    put:{...operation('Đánh dấu, bỏ qua hoặc mở lại một lần','markOccurrence'),parameters:[origin],requestBody:body(object({status:state})),responses:{'200':response('Trạng thái đã lưu.',object({status:state})),...common,...mutation}},
  },
  '/tasks/suggestion': {post: {...operation('Gợi ý chăm sóc theo hồ sơ và thời tiết', 'suggestCareForPlant'),
    parameters: [origin], requestBody: body(object({plantId:uuid, region:{...text,enum:['hanoi','danang','hcm']}})),
    responses:{'200':response('Gợi ý kèm nguồn và thời tiết.', object({advice:text,source:{...text,enum:['guide','model']},temperature:{type:'number'},rain:{type:'number'},provider:weatherProvider})), ...common, ...mutation}}},
  '/tasks/weather':{get:{...operation('Thời tiết hiện tại theo khu vực','getCareWeather'),parameters:[{name:'region',in:'query',required:true,schema:{...text,enum:['hanoi','danang','hcm']}}],responses:{'200':response('Nhiệt độ °C, lượng mưa mm và nhà cung cấp.',object({temperature:{type:'number'},rain:{type:'number'},provider:weatherProvider})),...common}}},
  '/notifications/{id}':{parameters:parameters('id'),delete:{...operation('Xóa một thông báo','deleteNotification'),parameters:[origin],responses:{'204':{description:'Đã xóa.'},...common,...mutation}}},
  '/reminders/preferences':{
    get:{...operation('Xem kênh nhắc lịch','getReminderPreferences'),responses:{'200':response('Các kênh khả dụng.',object({email:boolean,emailAvailable:boolean,publicKey:{...text,nullable:true}})),...common}},
    put:{...operation('Bật hoặc tắt email nhắc lịch','updateReminderPreferences'),parameters:[origin],requestBody:body(object({email:boolean})),responses:{'204':{description:'Đã lưu.'},...common,...mutation}}
  },
  '/reminders/device':{put:{...operation('Đăng ký hoặc bỏ thiết bị nhận nhắc','updateReminderDevice'),parameters:[origin],requestBody:body(object({endpoint:text,enabled:boolean})),responses:{'204':{description:'Đã cập nhật.'},...common,...mutation}}},
};
