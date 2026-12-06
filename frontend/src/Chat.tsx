import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BookOpen, CalendarClock, Check, Clock3, Leaf, MessageCircle, Plus, Send, Sprout,
  ThumbsDown, ThumbsUp, Trash2, X,
} from 'lucide-react';
import { cropLabels, displayError, request, type CropCode, type Page, type Plant, type Session as PlantCareSession } from './api';
import { usePage } from './collections';
import {
  ChatApiError, generateCarePlan, sendFeedback, streamChat,
  type CarePlanSuggestion, type ChatSource,
} from './chat-api';
import {
  deleteAllConversations, deleteConversation, listConversations, loadMessages, syncPlant,
  syncPlantForSchedule, type Conversation, type StoredMessage,
} from './chat-data';
import { chatPhotoError, prepareChatPhoto } from './chat-photo';
import { getSupabaseClient, SupabaseSetupError } from './supabase';
import { Dialog, ErrorNotice } from './ui';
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
type PreviewItem = CarePlanSuggestion & { clientId: string; selected: boolean; time: string };
type SchedulePreview = { plant: Plant; items: PreviewItem[]; saveStarted: boolean };
type UpcomingTask = {
  id: string;
  plantId: string;
  title: string;
  time: string;
  date: string;
  status: 'pending' | 'done' | 'skipped';
  nickname: string;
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
  const parsed = new Date(`${date}T12:00:00+07:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' }).format(parsed);
}

function vietnamToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
}

function dateAfter(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function scheduleTitle(title: string, plantName: string) {
  const suffix = ` · ${plantName}`;
  return `${title.slice(0, Math.max(1, 120 - suffix.length))}${suffix}`;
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
  const feedbackInFlight = useRef(new Set<string>());
  const scheduleInFlight = useRef(new Set<string>());
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationTitle, setConversationTitle] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [historyActionBusy, setHistoryActionBusy] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<Conversation | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [question, setQuestion] = useState(initialCrop ? `Mình muốn hỏi thêm về ${cropLabels[initialCrop]}.` : '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [upcomingTasks, setUpcomingTasks] = useState<UpcomingTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState('');
  const [scheduleBusyPlant, setScheduleBusyPlant] = useState('');
  const [scheduleNotice, setScheduleNotice] = useState('');
  const [schedulePreview, setSchedulePreview] = useState<SchedulePreview | null>(null);
  const [scheduleError, setScheduleError] = useState('');
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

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

  const refreshUpcomingTasks = useCallback(async () => {
    if (!client) return;
    setTasksLoading(true);
    setTasksError('');
    try {
      const from = vietnamToday();
      const page = await request<Page<UpcomingTask>>(`/tasks?from=${from}&to=${dateAfter(from, 13)}`);
      setUpcomingTasks(page.items);
    } catch (failure) {
      setTasksError(displayError(failure, onExpired));
    } finally {
      setTasksLoading(false);
    }
  }, [client, onExpired]);

  useEffect(() => {
    if (!client) return;
    void refreshConversations();
    void refreshUpcomingTasks();
  }, [client, refreshConversations, refreshUpcomingTasks]);

  useEffect(() => {
    if (!historyRef.current) return;
    historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [messages]);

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

  async function removeConversationFromHistory(conversation: Conversation) {
    if (!client || historyActionBusy || busy) return;
    setHistoryActionBusy(true);
    setHistoryError('');
    setConversations((current) => current.filter((item) => item.id !== conversation.id));
    if (conversationId === conversation.id) {
      setConversationId(null);
      setConversationTitle('');
      setMessages([]);
      retryPayloads.current.clear();
    }
    setConversationToDelete(null);
    try {
      await deleteConversation(client, conversation.id);
      await refreshConversations();
    } catch (failure) {
      setHistoryError(messageError(failure));
      await refreshConversations();
    } finally {
      setHistoryActionBusy(false);
    }
  }

  async function removeAllConversations() {
    if (!client || historyActionBusy || busy) return;
    setHistoryActionBusy(true);
    setHistoryError('');
    setConversations([]);
    setConversationId(null);
    setConversationTitle('');
    setMessages([]);
    retryPayloads.current.clear();
    try {
      const deleted = await deleteAllConversations(client);
      setDeleteAllOpen(false);
      setScheduleNotice('');
      setHistoryError(deleted ? '' : 'Không có cuộc trò chuyện nào để xóa.');
    } catch (failure) {
      setHistoryError(messageError(failure));
      await refreshConversations();
    } finally {
      setHistoryActionBusy(false);
    }
  }

  async function createSchedulePreview(plant: Plant) {
    if (!client || scheduleInFlight.current.has(plant.id)) return;
    scheduleInFlight.current.add(plant.id);
    setScheduleBusyPlant(plant.id);
    setScheduleNotice('');
    setScheduleError('');
    try {
      const position = includeLocation ? await getOptionalPosition() : undefined;
      if (includeLocation && !position) setLocationNotice('Không lấy được vị trí; bản xem trước vẫn được tạo mà không có dữ liệu thời tiết.');
      await syncPlantForSchedule(client, session.user.id, plant);
      const suggestions = await generateCarePlan(client, plant.id, position);
      setSchedulePreview({
        plant,
        saveStarted: false,
        items: suggestions.map((item) => ({
          ...item,
          clientId: crypto.randomUUID(),
          selected: true,
          time: '07:00',
        })),
      });
      setMobileToolsOpen(false);
    } catch (failure) {
      setScheduleError(messageError(failure));
      handleAuthFailure(failure);
    } finally {
      scheduleInFlight.current.delete(plant.id);
      setScheduleBusyPlant('');
    }
  }

  function updatePreviewItem(clientId: string, patch: Partial<Pick<PreviewItem, 'selected' | 'time'>>) {
    setSchedulePreview((current) => !current || current.saveStarted ? current : ({
      ...current,
      items: current.items.map((item) => item.clientId === clientId ? { ...item, ...patch } : item),
    }));
  }

  async function addSelectedScheduleItems() {
    const preview = schedulePreview;
    const selected = preview?.items.filter((item) => item.selected) ?? [];
    if (!preview || !selected.length || scheduleBusyPlant) return;
    setSchedulePreview((current) => current && ({ ...current, saveStarted: true }));
    setScheduleBusyPlant('saving');
    setScheduleError('');
    try {
      for (const item of selected) {
        await request('/schedules', {
          method: 'POST',
          body: {
            plantId: preview.plant.id,
            clientId: item.clientId,
            activity: item.activity,
            title: scheduleTitle(item.title, preview.plant.nickname),
            startDate: item.date,
            time: item.time,
            recurrence: 'once',
            interval: 1,
            active: true,
            note: item.note,
            remindBefore: 0,
          },
        });
      }
      setScheduleNotice(`Đã thêm ${selected.length} việc của ${preview.plant.nickname} vào Đặt lịch. Nhắc đến hạn sẽ xuất hiện trong chuông thông báo.`);
      setSchedulePreview(null);
      await refreshUpcomingTasks();
    } catch (failure) {
      setScheduleError(displayError(failure, onExpired));
    } finally {
      setScheduleBusyPlant('');
    }
  }

  if (!client) {
    return <section className="pc-chat" aria-labelledby="chat-title">
      <header className="pc-chat-header"><span className="pc-chat-avatar"><Leaf aria-hidden="true" /></span><div><h1 id="chat-title">Chat AI</h1><p>Trợ lý chăm sóc cây PlantCare</p></div></header>
      <div className="pc-chat-auth"><ErrorNotice message={clientState.error} /><p>Trợ lý AI chưa thể kết nối cho đến khi cấu hình frontend.</p></div>
      <p className="pc-chat-disclaimer">Kết quả chỉ mang tính tham khảo, bệnh nặng nên hỏi cán bộ khuyến nông.</p>
    </section>;
  }

  const prompts = initialPrompts;
  const selectedPreviewCount = schedulePreview?.items.filter((item) => item.selected).length ?? 0;
  const toolsPanel = <>
    <section className="pc-chat-side-section">
      <div className="pc-chat-side-heading">
        <h2>Lịch sử trò chuyện</h2>
        <button type="button" className="pc-chat-icon-button" aria-label="Cuộc trò chuyện mới" disabled={busy || historyActionBusy} onClick={startNewConversation}><Plus size={19} aria-hidden="true" /></button>
      </div>
      {conversations.length > 0 && <button type="button" className="text-button pc-chat-delete-all" disabled={busy || historyActionBusy} onClick={() => setDeleteAllOpen(true)}>Xóa tất cả lịch sử</button>}
      <ErrorNotice message={historyError} />
      {historyLoading && <p className="pc-chat-side-status">Đang tải lịch sử…</p>}
      {!historyLoading && !conversations.length && <p className="pc-chat-side-status">Chưa có cuộc trò chuyện nào.</p>}
      <ul className="pc-chat-history-list">
        {conversations.map((conversation) => <li key={conversation.id}>
          <button type="button" className="pc-chat-history-open" disabled={busy || messagesLoading || historyActionBusy} aria-current={conversation.id === conversationId ? 'page' : undefined} onClick={() => void openConversation(conversation)}>
            <MessageCircle size={15} aria-hidden="true" /><span>{conversation.title || 'Cuộc trò chuyện mới'}</span>
          </button>
          <button type="button" className="pc-chat-history-delete" aria-label={`Xóa cuộc trò chuyện ${conversation.title || 'mới'}`} disabled={busy || historyActionBusy} onClick={() => setConversationToDelete(conversation)}>
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </li>)}
      </ul>
      {historyError && <button type="button" className="text-button" onClick={() => void refreshConversations()}>Tải lại lịch sử</button>}
    </section>

    <section className="pc-chat-side-section">
      <div className="pc-chat-side-heading"><h2>Tạo lịch chăm sóc</h2><Sprout size={18} aria-hidden="true" /></div>
      <p className="pc-chat-side-help">Tạo bản xem trước theo loài, vị trí, ngày trồng, ghi chú và thời tiết nếu bạn bật chia sẻ vị trí.</p>
      <ErrorNotice message={garden.error} />
      {garden.page && plants.length === 0 && <p className="pc-chat-side-status">Vườn hiện chưa có cây. <a href="#garden">Thêm cây</a></p>}
      {!garden.page && !garden.error && <p className="pc-chat-side-status">Đang tải cây…</p>}
      <ul className="pc-chat-plant-list">
        {plants.map((plant) => <li key={plant.id}>
          <span><strong>{plant.nickname}</strong><small>{plant.speciesName}</small></span>
          <button type="button" className="pc-chat-small-action" disabled={!!scheduleBusyPlant} onClick={() => void createSchedulePreview(plant)}>
            {scheduleBusyPlant === plant.id ? 'Đang tạo…' : 'Tạo lịch AI'}
          </button>
        </li>)}
      </ul>
      {garden.page?.nextCursor && <button type="button" className="text-button" disabled={garden.loadingMore} onClick={() => void garden.loadMore()}>
        {garden.loadingMore ? 'Đang tải…' : 'Xem thêm cây'}
      </button>}
      {garden.error && <button type="button" className="text-button" onClick={garden.reload}>Tải lại cây</button>}
      <ErrorNotice message={scheduleError} />
    </section>

    <section className="pc-chat-side-section">
      <div className="pc-chat-side-heading"><h2>Lịch sắp tới</h2><Clock3 size={18} aria-hidden="true" /></div>
      <button type="button" className="text-button" onClick={() => void refreshUpcomingTasks()} disabled={tasksLoading}>
        {tasksLoading ? 'Đang tải…' : 'Làm mới danh sách'}
      </button>
      <ErrorNotice message={tasksError} />
      {!upcomingTasks.length && !tasksLoading && !tasksError && <p className="pc-chat-side-status">Chưa có lịch trong 14 ngày tới. Tạo lịch từ cây trong vườn.</p>}
      <ul className="pc-chat-reminder-list">
        {upcomingTasks.map((task) => <li key={`${task.id}:${task.date}`}>
          <span><strong>{task.title}</strong><small>{task.nickname} · {localDate(task.date)} · {task.time}</small></span>
          {task.status === 'done' && <Check size={16} aria-label="Đã hoàn thành" />}
          {task.status === 'skipped' && <span className="pc-chat-task-status">Đã bỏ qua</span>}
        </li>)}
      </ul>
      <a className="text-button pc-chat-open-schedule" href="#schedule">Mở Đặt lịch</a>
      <p className="pc-chat-side-status">Thông báo đến hạn sẽ xuất hiện trong chuông. Push gửi khi đã bật kênh và có thiết bị đăng ký.</p>
    </section>
  </>;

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
      <button type="button" className="pc-chat-tools-button" onClick={() => setMobileToolsOpen(true)}>
        <CalendarClock size={17} aria-hidden="true" /><span>Lịch & lịch sử</span>
      </button>
    </header>

    <div className="pc-chat-layout">
      <aside className="pc-chat-sidebar" aria-label="Lịch sử và chăm sóc cây">{toolsPanel}</aside>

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
          {scheduleNotice && <p className="pc-chat-notice" role="status">{scheduleNotice}</p>}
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

    {mobileToolsOpen && <Dialog className="pc-chat-tools-dialog" title="Lịch, cây và lịch sử" busy={historyActionBusy} onDismiss={() => setMobileToolsOpen(false)}>
      <div className="pc-chat-tools-content">{toolsPanel}</div>
    </Dialog>}
    {conversationToDelete && <Dialog title="Xóa cuộc trò chuyện?" busy={historyActionBusy} onDismiss={() => setConversationToDelete(null)}>
      <p>Tin nhắn trong “{conversationToDelete.title || 'Cuộc trò chuyện mới'}” cũng sẽ bị xóa.</p>
      <ErrorNotice message={historyError} />
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={historyActionBusy} onClick={() => setConversationToDelete(null)}>Giữ lại</button>
        <button type="button" className="button button-primary" disabled={historyActionBusy} onClick={() => void removeConversationFromHistory(conversationToDelete)}>Xóa trò chuyện</button>
      </div>
    </Dialog>}
    {deleteAllOpen && <Dialog title="Xóa toàn bộ lịch sử?" busy={historyActionBusy} onDismiss={() => setDeleteAllOpen(false)}>
      <p>Tất cả cuộc trò chuyện và tin nhắn đi kèm sẽ bị xóa khỏi tài khoản.</p>
      <ErrorNotice message={historyError} />
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={historyActionBusy} onClick={() => setDeleteAllOpen(false)}>Giữ lại</button>
        <button type="button" className="button button-primary" disabled={historyActionBusy} onClick={() => void removeAllConversations()}>{historyActionBusy ? 'Đang xóa…' : 'Xóa tất cả'}</button>
      </div>
    </Dialog>}
    {schedulePreview && <Dialog className="pc-chat-schedule-dialog" title={`Xem trước lịch · ${schedulePreview.plant.nickname}`} busy={scheduleBusyPlant === 'saving'} onDismiss={() => setSchedulePreview(null)}>
      <p className="pc-chat-preview-help">Chọn từng việc và giờ theo múi giờ Việt Nam. Mặc định là 07:00. Các việc được thêm sẽ xuất hiện trong tab Đặt lịch.</p>
      <ErrorNotice message={scheduleError} />
      <ul className="pc-chat-preview-list">
        {schedulePreview.items.map((item) => <li key={item.clientId}>
          <label className="pc-chat-preview-task">
            <input type="checkbox" checked={item.selected} disabled={schedulePreview.saveStarted} onChange={(event) => updatePreviewItem(item.clientId, { selected: event.target.checked })} />
            <span><strong>{item.title} · {schedulePreview.plant.nickname}</strong><small>{localDate(item.date)} · {item.activity}</small></span>
          </label>
          <label className="pc-chat-preview-time">Giờ
            <input type="time" value={item.time} disabled={schedulePreview.saveStarted || !item.selected} onChange={(event) => updatePreviewItem(item.clientId, { time: event.target.value })} />
          </label>
          {item.note && <p>{item.note}</p>}
        </li>)}
      </ul>
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={scheduleBusyPlant === 'saving'} onClick={() => setSchedulePreview(null)}>Đóng</button>
        <button type="button" className="button button-primary" disabled={!selectedPreviewCount || scheduleBusyPlant === 'saving'} onClick={() => void addSelectedScheduleItems()}>
          {scheduleBusyPlant === 'saving' ? 'Đang thêm…' : schedulePreview.saveStarted ? 'Thử thêm lại cùng lịch' : `Thêm ${selectedPreviewCount} việc vào Đặt lịch`}
        </button>
      </div>
    </Dialog>}
  </section>;
}
