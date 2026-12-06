import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BookOpen, Check, Clock3, Leaf, MessageCircle, Plus, Send, Sprout, ThumbsDown,
  ThumbsUp, X,
} from 'lucide-react';
import { cropLabels, displayError, request, type CropCode, type Plant, type Session as PlantCareSession } from './api';
import { usePage } from './collections';
import {
  ChatApiError, createCareSchedule, sendFeedback, streamChat,
  type ChatSource,
} from './chat-api';
import {
  listConversations, listReminders, loadMessages, setReminderDone, syncPlant, syncPlantForSchedule,
  type Conversation, type Reminder, type StoredMessage,
} from './chat-data';
import { chatPhotoError, prepareChatPhoto } from './chat-photo';
import { getSupabaseClient, SupabaseSetupError } from './supabase';
import { ErrorNotice } from './ui';
import './chat.css';

type UiMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  hasImage: boolean;
  sources: ChatSource[];
  messageId?: string;
  feedback?: 1 | -1;
  feedbackPending?: boolean;
  streaming?: boolean;
  failure?: string;
  retryable?: boolean;
};

type RetryPayload = {
  text: string;
  image: File | null;
  includeLocation: boolean;
  userMessageId: string;
  plantId?: string;
};

type ActiveRequest = { controller: AbortController; timedOut: boolean };
type ClientState = { client: SupabaseClient | null; error: string };

const initialPrompts = ['Lá vàng có phải do tưới nhiều?', 'Làm sao kiểm tra cây thiếu sáng?', 'Nên chăm cây mới trồng thế nào?'];
const timeoutMs = 120_000;

function messageFromStored(item: StoredMessage): UiMessage {
  return {
    id: item.id,
    role: item.role,
    content: item.content,
    hasImage: item.has_image,
    sources: [],
  };
}

function messageError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return 'Đã xảy ra lỗi. Hãy thử lại.';
}

function groupedSources(sources: ChatSource[]) {
  const grouped = new Map<string, { title: string; url: string | null; numbers: number[] }>();
  for (const source of sources) {
    const key = source.title.trim().toLocaleLowerCase();
    const current = grouped.get(key);
    if (current) {
      if (!current.numbers.includes(source.n)) current.numbers.push(source.n);
      if (!current.url && source.url) current.url = source.url;
    } else {
      grouped.set(key, { title: source.title, url: source.url, numbers: [source.n] });
    }
  }
  return [...grouped.values()];
}

function safeSourceUrl(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function getOptionalPosition(): Promise<{ lat: number; lon: number } | undefined> {
  if (!navigator.geolocation) return Promise.resolve(undefined);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
    () => resolve(undefined),
    { enableHighAccuracy: false, maximumAge: 300_000, timeout: 7_000 },
  ));
}

function localDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(parsed);
}

export function Chat({ session, onExpired, initialCrop, initialPlantId }: {
  session: PlantCareSession; onExpired: () => void; initialCrop?: CropCode; initialPlantId?: string;
}) {
  const clientState = useMemo<ClientState>(() => {
    try {
      return { client: getSupabaseClient(), error: '' };
    } catch (error) {
      return {
        client: null,
        error: error instanceof SupabaseSetupError ? error.message : 'Không thể khởi tạo kết nối Supabase.',
      };
    }
  }, []);
  const client = clientState.client;
  const garden = usePage<Plant>('/plants?archived=false&limit=100', onExpired);
  const [routePlant, setRoutePlant] = useState<Plant | null>(null);
  const [selectedPlantId, setSelectedPlantId] = useState(initialPlantId ?? '');
  const [plantSyncing, setPlantSyncing] = useState(false);
  const [plantSyncError, setPlantSyncError] = useState('');
  const plants = useMemo(() => {
    const items = garden.page?.items ?? [];
    return routePlant && !items.some(({ id }) => id === routePlant.id) ? [routePlant, ...items] : items;
  }, [garden.page?.items, routePlant]);
  const selectedPlant = plants.find(({ id }) => id === selectedPlantId);
  const historyRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const activeRequest = useRef<ActiveRequest | null>(null);
  const retryPayloads = useRef(new Map<string, RetryPayload>());
  const notifiedReminders = useRef(new Set<string>());
  const feedbackInFlight = useRef(new Set<string>());
  const scheduleInFlight = useRef(new Set<string>());
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationTitle, setConversationTitle] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [question, setQuestion] = useState(initialCrop ? `Mình muốn hỏi thêm về ${cropLabels[initialCrop]}.` : '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [remindersLoading, setRemindersLoading] = useState(false);
  const [remindersError, setRemindersError] = useState('');
  const [scheduleBusyPlant, setScheduleBusyPlant] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const [notificationNotice, setNotificationNotice] = useState('');

  useEffect(() => () => activeRequest.current?.controller.abort(), []);

  useEffect(() => {
    if (!initialPlantId) return;
    setSelectedPlantId(initialPlantId);
    const controller = new AbortController();
    void request<Plant>(`/plants/${encodeURIComponent(initialPlantId)}`, { signal: controller.signal })
      .then((plant) => {
        if (!controller.signal.aborted) setRoutePlant(plant);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setPlantSyncError(displayError(failure, onExpired));
      });
    return () => controller.abort();
  }, [initialPlantId]);

  useEffect(() => {
    if (!client || !selectedPlant) {
      setPlantSyncing(false);
      return;
    }
    let active = true;
    setPlantSyncing(true);
    setPlantSyncError('');
    void syncPlant(client, session.user.id, selectedPlant)
      .then(() => { if (active) setPlantSyncing(false); })
      .catch((failure: unknown) => {
        if (active) {
          setPlantSyncing(false);
          setPlantSyncError(messageError(failure));
        }
      });
    return () => { active = false; };
  }, [client, selectedPlant, session.user.id]);

  const refreshConversations = useCallback(async () => {
    if (!client) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      setConversations(await listConversations(client));
    } catch (failure) {
      setHistoryError(messageError(failure));
    } finally {
      setHistoryLoading(false);
    }
  }, [client]);

  const refreshReminders = useCallback(async () => {
    if (!client) return;
    setRemindersLoading(true);
    setRemindersError('');
    try {
      setReminders(await listReminders(client));
    } catch (failure) {
      setRemindersError(messageError(failure));
    } finally {
      setRemindersLoading(false);
    }
  }, [client]);

  useEffect(() => {
    if (!client) return;
    void refreshConversations();
    void refreshReminders();
  }, [client, refreshConversations, refreshReminders]);

  useEffect(() => {
    if (!historyRef.current) return;
    historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (notificationPermission !== 'granted') return;
    const timers: number[] = [];
    for (const reminder of reminders) {
      if (reminder.done) continue;
      const key = `${reminder.id}:${reminder.due_date}`;
      if (notifiedReminders.current.has(key)) continue;
      const dueAt = new Date(`${reminder.due_date}T09:00:00`).getTime();
      const delay = dueAt - Date.now();
      if (!Number.isFinite(dueAt) || delay < 0 || delay > 2_147_000_000) continue;
      timers.push(window.setTimeout(() => {
        notifiedReminders.current.add(key);
        const plant = garden.page?.items.find((item) => item.id === reminder.plant_id);
        try {
          new Notification('Đến lịch chăm sóc cây', {
            body: `${plant?.nickname ?? reminder.plantName ?? 'Cây của bạn'}: ${reminder.task}`,
            tag: key,
          });
        } catch {
          setNotificationNotice('Trình duyệt không tạo được thông báo. Bạn vẫn có thể xem lịch nhắc trong ứng dụng.');
        }
      }, delay));
    }
    return () => timers.forEach(window.clearTimeout);
  }, [notificationPermission, reminders, garden.page?.items]);

  useEffect(() => {
    if (!conversationId) return;
    const active = conversations.find((item) => item.id === conversationId);
    if (active?.title) setConversationTitle(active.title);
  }, [conversationId, conversations]);

  function handleAuthFailure(failure: unknown) {
    if (failure instanceof ChatApiError && failure.kind === 'auth') onExpired();
  }

  function startNewConversation() {
    if (busy) return;
    setConversationId(null);
    setConversationTitle('');
    setMessages([]);
    setQuestion('');
    setPhoto(null);
    setError('');
    setLocationNotice('');
    retryPayloads.current.clear();
  }

  async function openConversation(conversation: Conversation) {
    if (!client || busy || messagesLoading) return;
    setMessagesLoading(true);
    setHistoryError('');
    setError('');
    try {
      const stored = await loadMessages(client, conversation.id);
      setConversationId(conversation.id);
      setConversationTitle(conversation.title);
      setSelectedPlantId(conversation.plant_id ?? '');
      if (conversation.plant_id && !plants.some(({ id }) => id === conversation.plant_id)) {
        void request<Plant>(`/plants/${encodeURIComponent(conversation.plant_id)}`)
          .then(setRoutePlant)
          .catch((failure: unknown) => setPlantSyncError(displayError(failure, onExpired)));
      }
      setMessages(stored.map(messageFromStored));
      retryPayloads.current.clear();
    } catch (failure) {
      setHistoryError(messageError(failure));
    } finally {
      setMessagesLoading(false);
    }
  }

  async function sendMessage(
    rawText: string,
    selectedPhoto: File | null,
    useLocation: boolean,
    existingUserMessageId?: string,
    failedAssistantId?: string,
    plantIdForMessage = selectedPlantId,
  ) {
    if (!client || busy || activeRequest.current) return;
    const text = rawText.trim() || (selectedPhoto ? 'Hãy xem ảnh cây này và gợi ý cách chăm sóc.' : '');
    if (!text) {
      setError('Nhập câu hỏi hoặc chọn ảnh trước khi gửi.');
      return;
    }
    if (text.length > 2000) {
      setError('Câu hỏi tối đa 2.000 ký tự.');
      return;
    }
    if (selectedPhoto) {
      const photoIssue = chatPhotoError(selectedPhoto);
      if (photoIssue) {
        setError(photoIssue);
        return;
      }
    }

    const userMessageId = existingUserMessageId ?? crypto.randomUUID();
    const assistantId = crypto.randomUUID();
    const retryPayload: RetryPayload = {
      text,
      image: selectedPhoto,
      includeLocation: useLocation,
      userMessageId,
      plantId: plantIdForMessage || undefined,
    };
    const controller = new AbortController();
    const request: ActiveRequest = { controller, timedOut: false };
    activeRequest.current = request;
    setBusy(true);
    setError('');
    setLocationNotice('');
    setScheduleNotice('');
    setPhoto(null);
    setQuestion('');
    setMessages((current) => {
      const withoutPreviousFailure = failedAssistantId
        ? current.filter((item) => item.id !== failedAssistantId)
        : current;
      const withUser = existingUserMessageId
        ? withoutPreviousFailure
        : [...withoutPreviousFailure, {
          id: userMessageId,
          role: 'user' as const,
          content: text,
          hasImage: Boolean(selectedPhoto),
          sources: [],
        }];
      return [...withUser, {
        id: assistantId,
        role: 'assistant',
        content: '',
        hasImage: false,
        sources: [],
        streaming: true,
      }];
    });

    const timeoutTimer = window.setTimeout(() => {
      request.timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const [image, position] = await Promise.all([
        selectedPhoto ? prepareChatPhoto(selectedPhoto) : Promise.resolve(undefined),
        useLocation ? getOptionalPosition() : Promise.resolve(undefined),
      ]);
      if (useLocation && !position) setLocationNotice('Không lấy được vị trí; câu hỏi vẫn được gửi bình thường.');
      if (plantIdForMessage) {
        const plant = plants.find(({ id }) => id === plantIdForMessage);
        if (!plant) throw new Error('Không tìm thấy hồ sơ cây đang chọn. Hãy chọn lại cây rồi thử lại.');
        await syncPlant(client, session.user.id, plant);
      }
      await streamChat(client, {
        message: text,
        ...(conversationId ? { conversationId } : {}),
        ...(image ? { image } : {}),
        ...(position ?? {}),
        ...(plantIdForMessage ? { plantId: plantIdForMessage } : {}),
      }, {
        onConversationId: (id, sources) => {
          setConversationId(id);
          if (!conversationTitle) setConversationTitle(text.slice(0, 60));
          setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, sources } : item));
        },
        onToken: (token) => setMessages((current) => current.map((item) => item.id === assistantId
          ? { ...item, content: item.content + token } : item)),
        onDone: (messageId) => setMessages((current) => current.map((item) => item.id === assistantId
          ? { ...item, messageId, streaming: false } : item)),
      }, { signal: controller.signal });
      retryPayloads.current.delete(failedAssistantId ?? '');
      await refreshConversations();
    } catch (failure) {
      const failureText = request.timedOut
        ? 'Máy chủ chưa phản hồi trong 2 phút. Bạn có thể thử lại.'
        : controller.signal.aborted
          ? 'Đã dừng câu trả lời. Bạn có thể thử gửi lại.'
          : messageError(failure);
      retryPayloads.current.set(assistantId, retryPayload);
      setMessages((current) => current.map((item) => item.id === assistantId
        ? { ...item, streaming: false, failure: failureText, retryable: true } : item));
      setError(failure instanceof ChatApiError && failure.kind === 'auth' ? failureText : '');
      handleAuthFailure(failure);
    } finally {
      window.clearTimeout(timeoutTimer);
      if (activeRequest.current === request) activeRequest.current = null;
      setBusy(false);
    }
  }

  function submitMessage(event: FormEvent) {
    event.preventDefault();
    void sendMessage(question, photo, includeLocation);
  }

  function retryMessage(assistantId: string) {
    const payload = retryPayloads.current.get(assistantId);
    if (!payload || busy) return;
    retryPayloads.current.delete(assistantId);
    void sendMessage(payload.text, payload.image, payload.includeLocation, payload.userMessageId, assistantId, payload.plantId);
  }

  function choosePhoto(input: HTMLInputElement) {
    const selected = input.files?.[0] ?? null;
    input.value = '';
    if (!selected) return;
    const issue = chatPhotoError(selected);
    setError(issue);
    setPhoto(issue ? null : selected);
  }

  async function rateMessage(message: UiMessage, rating: 1 | -1) {
    if (!client || !message.messageId || message.feedback || message.feedbackPending || feedbackInFlight.current.has(message.id)) return;
    feedbackInFlight.current.add(message.id);
    setMessages((current) => current.map((item) => item.id === message.id ? { ...item, feedbackPending: true } : item));
    try {
      await sendFeedback(client, message.messageId, rating);
      setMessages((current) => current.map((item) => item.id === message.id
        ? { ...item, feedback: rating, feedbackPending: false } : item));
    } catch (failure) {
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, feedbackPending: false } : item));
      setError(messageError(failure));
      handleAuthFailure(failure);
    } finally {
      feedbackInFlight.current.delete(message.id);
    }
  }

  async function createSchedule(plant: Plant) {
    if (!client || scheduleInFlight.current.has(plant.id)) return;
    scheduleInFlight.current.add(plant.id);
    setScheduleBusyPlant(plant.id);
    setScheduleNotice('');
    setRemindersError('');
    try {
      const position = includeLocation ? await getOptionalPosition() : undefined;
      if (includeLocation && !position) setLocationNotice('Không lấy được vị trí; lịch vẫn được tạo mà không có dữ liệu thời tiết.');
      await syncPlantForSchedule(client, session.user.id, plant);
      const result = await createCareSchedule(client, plant.id, position);
      await refreshReminders();
      setScheduleNotice(`Đã tạo ${result.reminders.length} nhắc việc cho ${plant.nickname}.`);
    } catch (failure) {
      setRemindersError(messageError(failure));
      handleAuthFailure(failure);
    } finally {
      scheduleInFlight.current.delete(plant.id);
      setScheduleBusyPlant('');
    }
  }

  async function toggleReminder(reminder: Reminder) {
    if (!client || scheduleBusyPlant) return;
    setScheduleBusyPlant(reminder.id);
    try {
      await setReminderDone(client, reminder.id, !reminder.done);
      setReminders((current) => current.map((item) => item.id === reminder.id ? { ...item, done: !item.done } : item));
    } catch (failure) {
      setRemindersError(messageError(failure));
    } finally {
      setScheduleBusyPlant('');
    }
  }

  async function enableNotifications() {
    if (typeof Notification === 'undefined') {
      setNotificationPermission('unsupported');
      setNotificationNotice('Trình duyệt này không hỗ trợ thông báo cục bộ.');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      setNotificationNotice(permission === 'granted'
        ? 'Thông báo được đặt khi ứng dụng đang mở; trình duyệt không thể đảm bảo nhắc khi ứng dụng đã đóng.'
        : 'Quyền thông báo chưa được cấp. Nhắc việc vẫn hiển thị trong ứng dụng.');
    } catch {
      setNotificationNotice('Không xin được quyền thông báo. Nhắc việc vẫn hiển thị trong ứng dụng.');
    }
  }

  if (!client) {
    return <section className="pc-chat" aria-labelledby="chat-title">
      <header className="pc-chat-header"><span className="pc-chat-avatar"><Leaf aria-hidden="true" /></span><div><h1 id="chat-title">Chat AI</h1><p>Trợ lý chăm sóc cây PlantCare</p></div></header>
      <div className="pc-chat-auth"><ErrorNotice message={clientState.error} /><p>Trợ lý AI chưa thể kết nối cho đến khi cấu hình frontend.</p></div>
      <p className="pc-chat-disclaimer">Kết quả chỉ mang tính tham khảo, bệnh nặng nên hỏi cán bộ khuyến nông.</p>
    </section>;
  }

  const groupedReminderList = reminders;
  const prompts = initialPrompts;

  return <section className="pc-chat" aria-labelledby="chat-title">
    <header className="pc-chat-header">
      <span className="pc-chat-avatar" aria-hidden="true"><Leaf size={24} /></span>
      <div className="pc-chat-heading">
        <h1 id="chat-title">Trợ lý chăm sóc cây</h1>
        <p>{session.user.email} · {conversationTitle || 'Hỏi về cây hoặc gửi ảnh để được gợi ý'}</p>
        <label className="pc-chat-plant-picker">
          <span>Đang tư vấn theo hồ sơ cây</span>
          <select value={selectedPlantId} disabled={busy || !plants.length} onChange={(event) => {
            setSelectedPlantId(event.target.value);
            setPlantSyncError('');
          }}>
            <option value="">Chưa chọn cây · tư vấn chung</option>
            {plants.map((plant) => <option key={plant.id} value={plant.id}>{plant.nickname} · {plant.speciesName}</option>)}
          </select>
          <small role="status">{selectedPlant
            ? `${selectedPlant.nickname} · ${selectedPlant.speciesName}${selectedPlant.location ? ` · ${selectedPlant.location}` : ''}${plantSyncing ? ' · đang đồng bộ' : ''}`
            : 'Chọn một cây để cá nhân hóa câu trả lời.'}</small>
          {plantSyncError && <ErrorNotice message={plantSyncError} />}
        </label>
      </div>
    </header>

    <div className="pc-chat-layout">
      <aside className="pc-chat-sidebar" aria-label="Lịch sử và chăm sóc cây">
        <section className="pc-chat-side-section">
          <div className="pc-chat-side-heading"><h2>Lịch sử trò chuyện</h2><button type="button" className="pc-chat-icon-button" aria-label="Cuộc trò chuyện mới" disabled={busy} onClick={startNewConversation}><Plus size={19} aria-hidden="true" /></button></div>
          <ErrorNotice message={historyError} />
          {historyLoading && <p className="pc-chat-side-status">Đang tải lịch sử…</p>}
          {!historyLoading && !conversations.length && <p className="pc-chat-side-status">Chưa có cuộc trò chuyện nào.</p>}
          <ul className="pc-chat-history-list">
            {conversations.map((conversation) => <li key={conversation.id}>
              <button type="button" disabled={busy || messagesLoading} aria-current={conversation.id === conversationId ? 'page' : undefined} onClick={() => void openConversation(conversation)}>
                <MessageCircle size={15} aria-hidden="true" /><span>{conversation.title || 'Cuộc trò chuyện mới'}</span>
              </button>
            </li>)}
          </ul>
          {historyError && <button type="button" className="text-button" onClick={() => void refreshConversations()}>Tải lại lịch sử</button>}
        </section>

        <section className="pc-chat-side-section">
          <div className="pc-chat-side-heading"><h2>Tạo lịch chăm sóc</h2><Sprout size={18} aria-hidden="true" /></div>
          <p className="pc-chat-side-help">Khi chọn cây hoặc tạo lịch, hồ sơ cây được đồng bộ an toàn sang Supabase để cá nhân hóa tư vấn.</p>
          <ErrorNotice message={garden.error} />
          {garden.page && plants.length === 0 && <p className="pc-chat-side-status">Vườn hiện chưa có cây. <a href="#garden">Thêm cây</a></p>}
          {!garden.page && !garden.error && <p className="pc-chat-side-status">Đang tải cây…</p>}
          <ul className="pc-chat-plant-list">
            {plants.map((plant) => <li key={plant.id}>
              <span><strong>{plant.nickname}</strong><small>{plant.speciesName}</small></span>
              <button type="button" className="pc-chat-small-action" disabled={!!scheduleBusyPlant} onClick={() => void createSchedule(plant)}>
                {scheduleBusyPlant === plant.id ? 'Đang tạo…' : 'Tạo lịch'}
              </button>
            </li>)}
          </ul>
          {garden.page?.nextCursor && <button type="button" className="text-button" disabled={garden.loadingMore} onClick={() => void garden.loadMore()}>
            {garden.loadingMore ? 'Đang tải…' : 'Xem thêm cây'}
          </button>}
          {garden.error && <button type="button" className="text-button" onClick={garden.reload}>Tải lại cây</button>}
          {scheduleNotice && <p className="pc-chat-notice" role="status">{scheduleNotice}</p>}
          <ErrorNotice message={remindersError} />
        </section>

        <section className="pc-chat-side-section">
          <div className="pc-chat-side-heading"><h2>Nhắc việc</h2><Clock3 size={18} aria-hidden="true" /></div>
          <button type="button" className="text-button" onClick={() => void refreshReminders()} disabled={remindersLoading}>
            {remindersLoading ? 'Đang tải…' : 'Làm mới danh sách'}
          </button>
          {!groupedReminderList.length && !remindersLoading && <p className="pc-chat-side-status">Chưa có nhắc việc. Tạo lịch từ cây trong vườn.</p>}
          <ul className="pc-chat-reminder-list">
            {groupedReminderList.map((reminder) => {
              const plant = plants.find((item) => item.id === reminder.plant_id);
              return <li key={reminder.id} data-done={reminder.done}>
                <button type="button" className="pc-chat-reminder-check" aria-label={reminder.done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'} aria-pressed={reminder.done} disabled={scheduleBusyPlant === reminder.id} onClick={() => void toggleReminder(reminder)}>
                  {reminder.done && <Check size={14} aria-hidden="true" />}
                </button>
                <span><strong>{reminder.task}</strong><small>{plant?.nickname ?? reminder.plantName ?? 'Cây'} · {localDate(reminder.due_date)}</small></span>
              </li>;
            })}
          </ul>
          {notificationPermission !== 'granted' && <button type="button" className="text-button" onClick={() => void enableNotifications()}>
            Bật thông báo trên trình duyệt
          </button>}
          {notificationNotice && <p className="pc-chat-side-status" role="status">{notificationNotice}</p>}
        </section>
      </aside>

      <div className="pc-chat-conversation">
        <div className="pc-chat-history" role="log" aria-label="Tin nhắn" aria-live="polite" ref={historyRef}>
          {messagesLoading && <p className="pc-chat-side-status" role="status">Đang tải cuộc trò chuyện…</p>}
          {!messages.length && !messagesLoading && <div className="pc-chat-welcome">
            <span className="pc-chat-welcome-icon"><MessageCircle size={24} aria-hidden="true" /></span>
            <h2>Cây của bạn đang cần gì?</h2>
            <p>Mô tả dấu hiệu, hỏi cách chăm hoặc gửi ảnh lá để bắt đầu.</p>
          </div>}
          {messages.map((message) => (
            <article key={message.id} className={`pc-chat-message pc-chat-message-${message.role}`}>
              <div className={`pc-chat-bubble pc-chat-bubble-${message.role}`}>
                {message.hasImage && <span className="pc-chat-image-label">Ảnh cây đã gửi</span>}
                {message.content && <p>{message.content}</p>}
                {message.streaming && !message.content && <span className="pc-chat-typing" role="status" aria-label="AI đang trả lời"><i /><i /><i /></span>}
                {message.streaming && message.content && <span className="pc-chat-cursor" aria-hidden="true" />}
                {message.failure && <p className="pc-chat-message-error" role="status">{message.failure}</p>}
                {message.retryable && <button type="button" className="text-button" disabled={busy} onClick={() => retryMessage(message.id)}>Thử lại</button>}
              </div>
              {message.role === 'assistant' && groupedSources(message.sources).length > 0 && <ul className="pc-chat-sources" aria-label="Nguồn tham khảo">
                {groupedSources(message.sources).map((source) => {
                  const href = safeSourceUrl(source.url);
                  return <li key={`${source.title}:${source.numbers.join(',')}`}>
                    <BookOpen size={14} aria-hidden="true" />
                    {href
                      ? <a href={href} target="_blank" rel="noreferrer">[{source.numbers.join(', ')}] {source.title}</a>
                      : <span>[{source.numbers.join(', ')}] {source.title}</span>}
                  </li>;
                })}
              </ul>}
              {message.role === 'assistant' && message.messageId && <div className="pc-chat-feedback" aria-label="Đánh giá câu trả lời">
                <span>Hữu ích?</span>
                <button type="button" aria-label="Câu trả lời hữu ích" aria-pressed={message.feedback === 1} disabled={message.feedbackPending || message.feedback !== undefined} onClick={() => void rateMessage(message, 1)}><ThumbsUp size={16} aria-hidden="true" /></button>
                <button type="button" aria-label="Câu trả lời chưa hữu ích" aria-pressed={message.feedback === -1} disabled={message.feedbackPending || message.feedback !== undefined} onClick={() => void rateMessage(message, -1)}><ThumbsDown size={16} aria-hidden="true" /></button>
                {message.feedbackPending && <small role="status">Đang gửi…</small>}
                {message.feedback !== undefined && <small role="status">Cảm ơn bạn đã đánh giá.</small>}
              </div>}
            </article>
          ))}
        </div>

        {!messages.length && <div className="pc-chat-prompts" aria-label="Gợi ý câu hỏi">
          {prompts.map((prompt) => <button key={prompt} type="button" disabled={busy} onClick={() => void sendMessage(prompt, null, includeLocation)}>{prompt}</button>)}
        </div>}
        <form className="pc-chat-form" onSubmit={submitMessage}>
          <ErrorNotice message={error} />
          {locationNotice && <p className="pc-chat-location-note" role="status">{locationNotice}</p>}
          {photo && <div className="pc-chat-attachment">
            <span>{photo.name} · sẽ nén thành JPEG tối đa 1024 px</span>
            <button type="button" className="pc-chat-icon-button" aria-label="Bỏ ảnh đính kèm" disabled={busy} onClick={() => setPhoto(null)}><X size={17} aria-hidden="true" /></button>
          </div>}
          <input ref={pickerRef} type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => choosePhoto(event.currentTarget)} />
          <input ref={cameraRef} type="file" hidden accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy} onChange={(event) => choosePhoto(event.currentTarget)} />
          <div className="pc-chat-compose">
            <div className="pc-chat-photo-actions">
              <button type="button" className="pc-chat-icon-button" aria-label="Chọn ảnh từ thư viện" disabled={busy} onClick={() => pickerRef.current?.click()}><Plus size={19} aria-hidden="true" /></button>
              <button type="button" className="pc-chat-icon-button pc-chat-camera-button" aria-label="Chụp ảnh cây" disabled={busy} onClick={() => cameraRef.current?.click()}><Sprout size={18} aria-hidden="true" /></button>
            </div>
            <label className="pc-chat-input-label">
              <span className="pc-chat-sr">Câu hỏi chăm sóc cây</span>
              <textarea rows={2} maxLength={2000} value={question} disabled={busy} onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    void sendMessage(question, photo, includeLocation);
                  }
                }} placeholder="Hỏi về cây của bạn…" />
              <small>{question.length}/2000</small>
            </label>
            {busy
              ? <button type="button" className="pc-chat-stop" aria-label="Dừng trả lời" onClick={() => activeRequest.current?.controller.abort()}><X size={20} aria-hidden="true" /></button>
              : <button type="submit" className="pc-chat-send" aria-label="Gửi tin nhắn" disabled={!question.trim() && !photo}><Send size={19} aria-hidden="true" /></button>}
          </div>
          <label className="pc-chat-location-toggle">
            <input type="checkbox" checked={includeLocation} disabled={busy} onChange={(event) => setIncludeLocation(event.target.checked)} />
            Gửi vị trí khi cần thời tiết (tùy chọn)
          </label>
          <p className="pc-chat-disclaimer">Kết quả chỉ mang tính tham khảo, bệnh nặng nên hỏi cán bộ khuyến nông.</p>
        </form>
      </div>
    </div>
  </section>;
}
