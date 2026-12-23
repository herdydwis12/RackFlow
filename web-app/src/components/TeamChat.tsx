'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';

export interface ChatMessage {
  id: string;
  room_id?: string;
  user_id: string;
  sender_name: string;
  sender_role: string;
  message: string;
  batch_ref?: string | null;
  reply_to_id?: string | null;
  reply_to_sender?: string | null;
  reply_to_preview?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: 'image' | 'file' | string | null;
  created_at: string;
  pending?: boolean;
}

export interface ChatRoom {
  id: string;
  room_type: 'global' | 'group' | 'dm' | 'self';
  name: string;
  description?: string | null;
  member_ids: string[];
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ChatUserContact {
  id: string;
  display_name: string;
  email_handle: string;
  role: string;
}

export interface SendMessagePayload {
  room_id: string;
  message: string;
  batch_ref?: string | null;
  reply_to_id?: string | null;
  reply_to_sender?: string | null;
  reply_to_preview?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: 'image' | 'file' | null;
}

interface TeamChatProps {
  messages: ChatMessage[];
  currentUserId: string;
  currentUserName: string;
  currentUserRole: string;
  activeBatches: string[];
  allActiveBatches: Record<string, string>;
  realtimeConnected: boolean;
  loading: boolean;
  onSendMessage: (payload: SendMessagePayload) => void;
  onDeleteMessage: (messageId: string) => void;
  onJumpToBatch: (batchId: string) => void;
  initialAttachedBatch?: string | null;
  onConsumeInitialBatch?: () => void;
  onToast?: (title: string, msg: string, type?: 'error' | 'info' | 'ok') => void;
}

type SidebarFilter = 'ALL' | 'UNREAD' | 'GROUPS' | 'CONTACTS';

const GLOBAL_ROOM_ID = 'global_gudang';
const LAST_READ_KEY = 'rackradar_chat_last_read_v1';

// Subtle inline SVG pattern recreating WhatsApp's doodle canvas without external requests
const WA_DARK_PATTERN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cg fill='none' stroke='%23ffffff' stroke-opacity='0.045' stroke-width='1.2'%3E%3Crect x='14' y='14' width='22' height='16' rx='4'/%3E%3Ccircle cx='78' cy='24' r='9'/%3E%3Cpath d='M96 58l12 8-12 8z'/%3E%3Cpath d='M20 78h22v14H28l-8 6z'/%3E%3Ccircle cx='66' cy='86' r='11'/%3E%3Cpath d='M52 44l10-10 10 10'/%3E%3C/g%3E%3C/svg%3E")`;
const WA_LIGHT_PATTERN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cg fill='none' stroke='%231e3317' stroke-opacity='0.05' stroke-width='1.2'%3E%3Crect x='14' y='14' width='22' height='16' rx='4'/%3E%3Ccircle cx='78' cy='24' r='9'/%3E%3Cpath d='M96 58l12 8-12 8z'/%3E%3Cpath d='M20 78h22v14H28l-8 6z'/%3E%3Ccircle cx='66' cy='86' r='11'/%3E%3Cpath d='M52 44l10-10 10 10'/%3E%3C/g%3E%3C/svg%3E")`;

const SENDER_ACCENTS = ['#53bdeb', '#25d366', '#f59e0b', '#f472b6', '#a78bfa', '#fb923c'];

function getColorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % 997;
  }
  return SENDER_ACCENTS[Math.abs(hash) % SENDER_ACCENTS.length];
}

function getInitials(name: string): string {
  const cleaned = String(name || 'U')
    .replace(/\([^)]*\)/g, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (cleaned || 'U').slice(0, 2).toUpperCase();
}

function buildDmRoomId(u1: string, u2: string): string {
  if (u1 === u2) return `self_${u1}`;
  const [a, b] = [u1, u2].sort();
  return `dm_${a}_${b}`;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDayLabel(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const yest = new Date();
    yest.setDate(today.getDate() - 1);
    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    if (sameDay(d, today)) return 'Hari Ini';
    if (sameDay(d, yest)) return 'Kemarin';
    return d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatListTime(iso?: string): string {
  if (!iso) return '';
  const day = formatDayLabel(iso);
  if (day === 'Hari Ini') return formatTime(iso);
  if (day === 'Kemarin') return 'Kemarin';
  return day;
}

export default function TeamChat({
  messages,
  currentUserId,
  currentUserName,
  currentUserRole,
  activeBatches,
  allActiveBatches,
  realtimeConnected,
  loading,
  onSendMessage,
  onDeleteMessage,
  onJumpToBatch,
  initialAttachedBatch,
  onConsumeInitialBatch,
  onToast,
}: TeamChatProps) {
  const [darkTheme, setDarkTheme] = useState(false);
  const [rooms, setRooms] = useState<ChatRoom[]>([
    {
      id: GLOBAL_ROOM_ID,
      room_type: 'global',
      name: 'Grup Tim Gudang',
      description: 'Obrolan seluruh anggota gudang',
      member_ids: [],
    },
  ]);
  const [contacts, setContacts] = useState<ChatUserContact[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>(GLOBAL_ROOM_ID);
  const [mobileShowChat, setMobileShowChat] = useState(false);

  // Sidebar search & filter
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>('ALL');

  // Read timestamps per room (localStorage) for authentic green unread badges
  const [lastReadByRoom, setLastReadByRoom] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      return JSON.parse(window.localStorage.getItem(LAST_READ_KEY) || '{}');
    } catch {
      return {};
    }
  });

  // Active conversation controls
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachedBatch, setAttachedBatch] = useState<string | null>(null);
  const [batchPickerOpen, setBatchPickerOpen] = useState(false);
  const [batchSearch, setBatchSearch] = useState('');
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    previewUrl: string | null;
    isImage: boolean;
  } | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  // In-chat search & Lightbox image preview
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');
  const [lightboxImg, setLightboxImg] = useState<{ url: string; name: string } | null>(
    null
  );

  // Modal: Chat Baru / Buat Grup Baru
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [newChatTab, setNewChatTab] = useState<'DM' | 'GROUP'>('DM');
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<Set<string>>(
    new Set()
  );
  const [creatingRoom, setCreatingRoom] = useState(false);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const batchPickerRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);

  // Auto-attach batch when jumped from 3D Digital Twin "Tag ke CHAT" action
  useEffect(() => {
    if (!initialAttachedBatch) return;
    setAttachedBatch(initialAttachedBatch);
    setMobileShowChat(true);
    setTimeout(() => composerInputRef.current?.focus(), 60);
    onConsumeInitialBatch?.();
  }, [initialAttachedBatch, onConsumeInitialBatch]);

  // Load rooms & contacts from Supabase
  const fetchRoomsAndContacts = useCallback(async () => {
    try {
      const [{ data: roomData }, { data: userData }] = await Promise.all([
        supabase.from('chat_rooms').select('*').order('updated_at', { ascending: false }),
        supabase.rpc('rpc_list_chat_users'),
      ]);

      if (roomData && roomData.length > 0) {
        const list = roomData as ChatRoom[];
        if (!list.some((r) => r.id === GLOBAL_ROOM_ID)) {
          list.unshift({
            id: GLOBAL_ROOM_ID,
            room_type: 'global',
            name: 'Grup Tim Gudang',
            description: 'Obrolan seluruh anggota gudang',
            member_ids: [],
          });
        }
        setRooms(list);
      }

      if (Array.isArray(userData)) {
        setContacts(userData as ChatUserContact[]);
      }
    } catch {
      // Fallback jika RPC/tabel belum termuat
    }
  }, []);

  useEffect(() => {
    fetchRoomsAndContacts();

    const ch = supabase
      .channel('realtime_chat_rooms_wa_v1')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_rooms' },
        () => fetchRoomsAndContacts()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [fetchRoomsAndContacts]);

  // Mark active room as read whenever opened or new message arrives in it
  const markRoomAsRead = useCallback((roomId: string) => {
    const now = Date.now();
    setLastReadByRoom((prev) => {
      const next = { ...prev, [roomId]: now };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(LAST_READ_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    markRoomAsRead(activeRoomId);
  }, [activeRoomId, messages.length, markRoomAsRead]);

  // Close overlays on Escape / outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (batchPickerRef.current && !batchPickerRef.current.contains(e.target as Node)) {
        setBatchPickerOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBatchPickerOpen(false);
        setLightboxImg(null);
        setNewChatModalOpen(false);
        setInChatSearchOpen(false);
        setInChatSearch('');
        setReplyTo(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, []);

  // Build unified sidebar entries: Global Group + Saved Self Chat + Custom Groups + All Contacts as DMs
  const sidebarEntries = useMemo(() => {
    const contactById = new Map<string, ChatUserContact>();
    contacts.forEach((c) => contactById.set(c.id, c));

    const msgsByRoom = new Map<string, ChatMessage[]>();
    messages.forEach((m) => {
      const rid = m.room_id || GLOBAL_ROOM_ID;
      if (!msgsByRoom.has(rid)) msgsByRoom.set(rid, []);
      msgsByRoom.get(rid)!.push(m);
    });

    type Entry = {
      id: string;
      room_type: 'global' | 'group' | 'dm' | 'self';
      title: string;
      subtitle: string;
      roleTag?: string;
      peerUserId?: string;
      pinned?: boolean;
      lastMessage: ChatMessage | null;
      unreadCount: number;
      sortTs: number;
      existsInDb: boolean;
      memberIds: string[];
    };

    const entryMap = new Map<string, Entry>();

    const computeUnread = (rid: string, list: ChatMessage[]) => {
      if (rid === activeRoomId) return 0;
      const lastRead = lastReadByRoom[rid] || 0;
      return list.filter(
        (m) =>
          m.user_id !== currentUserId &&
          new Date(m.created_at).getTime() > lastRead
      ).length;
    };

    // 1. Add existing DB rooms
    rooms.forEach((r) => {
      const list = msgsByRoom.get(r.id) || [];
      const lastMsg = list.length > 0 ? list[list.length - 1] : null;
      let title = r.name;
      let subtitle = r.description || '';
      let roleTag: string | undefined;
      let peerUserId: string | undefined;

      if (r.room_type === 'self') {
        title = `${currentUserName || 'Saya'} (Anda)`;
        subtitle = 'Pesan & catatan pribadi';
        peerUserId = currentUserId;
      } else if (r.room_type === 'dm') {
        const otherId = r.member_ids.find((id) => id !== currentUserId);
        const peer = otherId ? contactById.get(otherId) : undefined;
        title = peer?.display_name || r.name;
        roleTag = peer?.role;
        subtitle = peer ? `${peer.role.toUpperCase()} · Obrolan Pribadi` : 'Obrolan Pribadi';
        peerUserId = otherId;
      } else if (r.room_type === 'global') {
        subtitle = `${Math.max(1, contacts.length)} anggota gudang`;
      } else {
        subtitle = `${r.member_ids.length} anggota grup`;
      }

      entryMap.set(r.id, {
        id: r.id,
        room_type: r.room_type,
        title,
        subtitle,
        roleTag,
        peerUserId,
        pinned: r.room_type === 'global' || r.room_type === 'self',
        lastMessage: lastMsg,
        unreadCount: computeUnread(r.id, list),
        sortTs: lastMsg
          ? new Date(lastMsg.created_at).getTime()
          : r.updated_at
          ? new Date(r.updated_at).getTime()
          : 0,
        existsInDb: true,
        memberIds: r.member_ids || [],
      });
    });

    // 2. Ensure Self-Notes "(Anda)" always appears right below Global Group (just like WhatsApp "(You)")
    const selfId = `self_${currentUserId}`;
    if (currentUserId && !entryMap.has(selfId)) {
      const list = msgsByRoom.get(selfId) || [];
      const lastMsg = list.length > 0 ? list[list.length - 1] : null;
      entryMap.set(selfId, {
        id: selfId,
        room_type: 'self',
        title: `${currentUserName || 'Saya'} (Anda)`,
        subtitle: 'Kirim catatan atau foto ke diri sendiri',
        peerUserId: currentUserId,
        pinned: true,
        lastMessage: lastMsg,
        unreadCount: 0,
        sortTs: lastMsg ? new Date(lastMsg.created_at).getTime() : 0,
        existsInDb: false,
        memberIds: [currentUserId],
      });
    }

    // 3. Ensure EVERY registered user appears as a direct chat entry so user can chat ANYONE in 1 click
    contacts.forEach((c) => {
      if (c.id === currentUserId) return;
      const dmId = buildDmRoomId(currentUserId, c.id);
      if (entryMap.has(dmId)) return;
      const list = msgsByRoom.get(dmId) || [];
      const lastMsg = list.length > 0 ? list[list.length - 1] : null;
      entryMap.set(dmId, {
        id: dmId,
        room_type: 'dm',
        title: c.display_name,
        subtitle: `${c.role.toUpperCase()} · Klik untuk mulai chat`,
        roleTag: c.role,
        peerUserId: c.id,
        pinned: false,
        lastMessage: lastMsg,
        unreadCount: computeUnread(dmId, list),
        sortTs: lastMsg ? new Date(lastMsg.created_at).getTime() : 0,
        existsInDb: false,
        memberIds: [currentUserId, c.id],
      });
    });

    const list = Array.from(entryMap.values());
    list.sort((a, b) => {
      if (a.id === GLOBAL_ROOM_ID) return -1;
      if (b.id === GLOBAL_ROOM_ID) return 1;
      if (a.room_type === 'self' && b.room_type !== 'self') return -1;
      if (b.room_type === 'self' && a.room_type !== 'self') return 1;
      if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
      return a.title.localeCompare(b.title);
    });

    return list;
  }, [rooms, contacts, messages, currentUserId, currentUserName, activeRoomId, lastReadByRoom]);

  const totalUnreadChats = useMemo(
    () => sidebarEntries.filter((e) => e.unreadCount > 0).length,
    [sidebarEntries]
  );

  const filteredSidebarEntries = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return sidebarEntries.filter((e) => {
      if (sidebarFilter === 'UNREAD' && e.unreadCount === 0) return false;
      if (sidebarFilter === 'GROUPS' && e.room_type !== 'global' && e.room_type !== 'group') {
        return false;
      }
      if (sidebarFilter === 'CONTACTS' && e.room_type !== 'dm' && e.room_type !== 'self') {
        return false;
      }
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.subtitle.toLowerCase().includes(q) ||
        (e.lastMessage?.message || '').toLowerCase().includes(q)
      );
    });
  }, [sidebarEntries, sidebarSearch, sidebarFilter]);

  const activeEntry = useMemo(
    () => sidebarEntries.find((e) => e.id === activeRoomId) || sidebarEntries[0],
    [sidebarEntries, activeRoomId]
  );

  const activeRoomMessages = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    return messages.filter((m) => {
      const rid = m.room_id || GLOBAL_ROOM_ID;
      if (rid !== activeRoomId) return false;
      if (!q) return true;
      return (
        (m.message || '').toLowerCase().includes(q) ||
        (m.sender_name || '').toLowerCase().includes(q) ||
        (m.batch_ref || '').toLowerCase().includes(q) ||
        (m.attachment_name || '').toLowerCase().includes(q)
      );
    });
  }, [messages, activeRoomId, inChatSearch]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeRoomMessages.length, activeRoomId]);

  const filteredBatches = useMemo(() => {
    const term = batchSearch.trim().toUpperCase();
    if (!term) return activeBatches.slice(0, 20);
    return activeBatches.filter((b) => b.toUpperCase().includes(term)).slice(0, 20);
  }, [activeBatches, batchSearch]);

  // Ensure DM / Self room exists in chat_rooms before inserting its first message
  const ensureRoomInDatabase = async (entry: (typeof sidebarEntries)[number]) => {
    if (entry.existsInDb || entry.id === GLOBAL_ROOM_ID) return;
    const { error } = await supabase.from('chat_rooms').upsert(
      {
        id: entry.id,
        room_type: entry.room_type,
        name: entry.title,
        description: entry.subtitle,
        member_ids: entry.memberIds,
        created_by: currentUserId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (!error) {
      await fetchRoomsAndContacts();
    }
  };

  // File pick / Ctrl+V paste image handler
  const attachSelectedFile = (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      onToast?.('File Terlalu Besar', 'Maksimal ukuran lampiran 10 MB.', 'error');
      return;
    }
    const isImage = file.type.startsWith('image/');
    const previewUrl = isImage ? URL.createObjectURL(file) : null;
    setPendingFile({ file, previewUrl, isImage });
  };

  const handlePasteInComposer = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const blob = items[i].getAsFile();
        if (blob) {
          e.preventDefault();
          const named = new File([blob], `screenshot_${Date.now()}.png`, {
            type: blob.type || 'image/png',
          });
          attachSelectedFile(named);
          break;
        }
      }
    }
  };

  // Submit text / media / reply / batch tag
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanText = draft.trim();
    if (!cleanText && !pendingFile) return;
    if (!activeEntry) return;

    let uploadedUrl: string | null = null;
    let uploadedName: string | null = null;
    let uploadedType: 'image' | 'file' | null = null;

    if (pendingFile) {
      setUploadingFile(true);
      try {
        const safeName = pendingFile.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${currentUserId}/${Date.now()}_${safeName}`;
        const { error: upErr } = await supabase.storage
          .from('chat-attachments')
          .upload(path, pendingFile.file, { upsert: false });
        if (upErr) throw upErr;

        const { data: pubData } = supabase.storage
          .from('chat-attachments')
          .getPublicUrl(path);
        uploadedUrl = pubData.publicUrl;
        uploadedName = pendingFile.file.name;
        uploadedType = pendingFile.isImage ? 'image' : 'file';
      } catch (err: any) {
        onToast?.(
          'Gagal Unggah Lampiran',
          err?.message || 'Periksa koneksi internet.',
          'error'
        );
        setUploadingFile(false);
        return;
      } finally {
        setUploadingFile(false);
      }
    }

    await ensureRoomInDatabase(activeEntry);

    onSendMessage({
      room_id: activeEntry.id,
      message: cleanText,
      batch_ref: attachedBatch,
      reply_to_id: replyTo && !replyTo.pending ? replyTo.id : null,
      reply_to_sender: replyTo
        ? replyTo.user_id === currentUserId
          ? 'Anda'
          : replyTo.sender_name
        : null,
      reply_to_preview: replyTo
        ? (replyTo.message || replyTo.attachment_name || 'Lampiran').slice(0, 90)
        : null,
      attachment_url: uploadedUrl,
      attachment_name: uploadedName,
      attachment_type: uploadedType,
    });

    // Update room timestamp so it rises to top across devices
    if (activeEntry.id !== GLOBAL_ROOM_ID) {
      supabase
        .from('chat_rooms')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', activeEntry.id)
        .then(() => {});
    }

    setDraft('');
    setReplyTo(null);
    setAttachedBatch(null);
    setBatchPickerOpen(false);
    setBatchSearch('');
    if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    setPendingFile(null);
  };

  // Create custom group
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const gName = newGroupName.trim();
    if (!gName || !currentUserId) return;

    setCreatingRoom(true);
    try {
      const members = Array.from(new Set([currentUserId, ...selectedGroupMembers]));
      const newId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const { error } = await supabase.from('chat_rooms').insert({
        id: newId,
        room_type: 'group',
        name: gName,
        description: `Grup dibuat oleh ${currentUserName}`,
        member_ids: members,
        created_by: currentUserId,
      });
      if (error) throw error;

      await fetchRoomsAndContacts();
      setActiveRoomId(newId);
      setMobileShowChat(true);
      setNewGroupName('');
      setSelectedGroupMembers(new Set());
      setNewChatModalOpen(false);
      onToast?.('Grup Dibuat', `Grup "${gName}" siap digunakan.`, 'ok');
    } catch (err: any) {
      onToast?.('Gagal Buat Grup', err?.message || 'Error.', 'error');
    } finally {
      setCreatingRoom(false);
    }
  };

  // Theme tokens (WhatsApp Dark matching screenshot vs WhatsApp Light)
  const th = darkTheme
    ? {
        shell: 'bg-[#111b21] text-[#e9edef]',
        sidebar: 'bg-[#111b21] border-[#222e35]',
        header: 'bg-[#202c33] border-[#222e35]',
        inputWrap: 'bg-[#202c33]',
        inputField: 'bg-[#2a3942] text-[#e9edef] placeholder-[#8696a0]',
        itemActive: 'bg-[#2a3942]',
        itemHover: 'hover:bg-[#202c33]',
        borderSub: 'border-[#222e35]',
        textMain: 'text-[#e9edef]',
        textMuted: 'text-[#8696a0]',
        canvasBg: '#0b141a',
        pattern: WA_DARK_PATTERN,
        sentBubble: 'bg-[#005c4b] text-[#e9edef]',
        recvBubble: 'bg-[#202c33] text-[#e9edef]',
        datePill: 'bg-[#182229] text-[#8696a0]',
        chip: 'bg-[#202c33] text-[#8696a0] hover:bg-[#2a3942]',
        chipActive: 'bg-[#0a332c] text-[#25d366]',
        quoteBg: 'bg-black/25',
      }
    : {
        shell: 'bg-[#F7F8FA] text-[#101828]',
        sidebar: 'bg-white border-[#E4E7EC]',
        header: 'bg-white border-[#E4E7EC]',
        inputWrap: 'bg-[#F2F4F7]',
        inputField: 'bg-white text-[#101828] placeholder-[#667085]',
        itemActive: 'bg-[#ECFDF3]',
        itemHover: 'hover:bg-[#F9FAFB]',
        borderSub: 'border-[#EAECF0]',
        textMain: 'text-[#101828]',
        textMuted: 'text-[#667085]',
        canvasBg: '#F4F6F8',
        pattern: WA_LIGHT_PATTERN,
        sentBubble: 'bg-[#DCFCE7] text-[#101828]',
        recvBubble: 'bg-white text-[#101828]',
        datePill: 'bg-white text-[#475467] border border-[#E4E7EC] shadow-xs',
        chip: 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]',
        chipActive: 'bg-[#ECFDF3] text-[#15803D] ring-1 ring-[#A6F4C5]',
        quoteBg: 'bg-black/5',
      };

  return (
    <main className={`flex h-full w-full overflow-hidden ${th.shell}`}>
      {/* ==================== LEFT PANE: WHATSAPP CHATS SIDEBAR ==================== */}
      <aside
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } h-full w-full shrink-0 flex-col border-r md:w-[320px] lg:w-[350px] ${th.sidebar}`}
      >
        {/* Sidebar Header ("Chat Tim" + New Chat / Group button) */}
        <div className="flex shrink-0 items-center justify-between px-4 pt-3.5 pb-2.5">
          <h1 className={`m-0 text-lg font-bold tracking-tight ${th.textMain}`}>Chat Tim</h1>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Ubah tema gelap atau terang"
              title={darkTheme ? 'Ganti ke Tema Terang' : 'Ganti ke Tema Gelap'}
              onClick={() => setDarkTheme((d) => !d)}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition ${th.itemHover} ${th.textMuted}`}
            >
              {darkTheme ? (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4.5 w-4.5"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4.5 w-4.5"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              aria-label="Chat baru atau buat grup"
              title="Chat Baru / Buat Grup"
              onClick={() => setNewChatModalOpen(true)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#15803D] text-white shadow-xs transition hover:bg-[#166534] active:scale-95"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
                <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2Zm7 4v2H9v2h2v2h2v-2h2v-2h-2V8h-2Z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="shrink-0 px-3 pb-2">
          <div
            className={`flex h-9 items-center gap-2.5 rounded-full px-3.5 ${th.inputWrap}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className={`h-4 w-4 shrink-0 fill-current ${th.textMuted}`}
            >
              <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
            </svg>
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Cari atau mulai chat baru"
              aria-label="Cari atau mulai chat baru"
              className={`w-full bg-transparent text-xs font-medium focus:outline-none ${th.textMain} placeholder-[#8696a0]`}
            />
            {sidebarSearch && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSidebarSearch('')}
                className={`text-xs font-bold ${th.textMuted}`}
              >
                X
              </button>
            )}
          </div>
        </div>

        {/* Filter Chips (All, Unread, Groups, Contacts) */}
        <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2.5">
          {(
            [
              { id: 'ALL', label: 'Semua' },
              {
                id: 'UNREAD',
                label: totalUnreadChats > 0 ? `Belum Dibaca ${totalUnreadChats}` : 'Belum Dibaca',
              },
              { id: 'GROUPS', label: 'Grup' },
              { id: 'CONTACTS', label: 'Kontak' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={sidebarFilter === f.id}
              onClick={() => setSidebarFilter(f.id)}
              className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition ${
                sidebarFilter === f.id ? th.chipActive : th.chip
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto px-1.5 pb-3">
          {filteredSidebarEntries.length === 0 ? (
            <div className={`py-10 text-center text-xs ${th.textMuted}`}>
              Tidak ada chat atau kontak ditemukan.
            </div>
          ) : (
            filteredSidebarEntries.map((entry) => {
              const isActive = entry.id === activeRoomId;
              const isGroup = entry.room_type === 'global' || entry.room_type === 'group';
              const isSelf = entry.room_type === 'self';
              const lastMsg = entry.lastMessage;
              const previewText = lastMsg
                ? lastMsg.attachment_url && !lastMsg.message
                  ? lastMsg.attachment_type === 'image'
                    ? 'Foto'
                    : lastMsg.attachment_name || 'Lampiran'
                  : lastMsg.message
                : entry.subtitle;

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(entry.id);
                    setMobileShowChat(true);
                    setReplyTo(null);
                    setInChatSearchOpen(false);
                    setInChatSearch('');
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    isActive ? th.itemActive : th.itemHover
                  }`}
                >
                  {/* Avatar */}
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                    style={{
                      backgroundColor: isGroup
                        ? '#008069'
                        : isSelf
                        ? '#4a7c3a'
                        : getColorForName(entry.title),
                    }}
                  >
                    {isGroup ? (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="h-5 w-5 fill-current"
                      >
                        <path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-2.67 0-8 1.34-8 4v2h10v-2c0-1.18.43-2.25 1.15-3.13A11.5 11.5 0 0 0 8 13Zm8 0c-.34 0-.7.02-1.08.06 1.24.89 2.08 2.08 2.08 3.94v2h7v-2c0-2.66-5.33-4-8-4Z" />
                      </svg>
                    ) : (
                      getInitials(entry.title)
                    )}
                  </div>

                  {/* Middle Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`truncate text-sm font-semibold ${th.textMain}`}>
                        {entry.title}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] ${
                          entry.unreadCount > 0 ? 'font-bold text-[#25d366]' : th.textMuted
                        }`}
                      >
                        {formatListTime(lastMsg?.created_at)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={`flex min-w-0 items-center gap-1 truncate text-xs ${th.textMuted}`}>
                        {lastMsg && lastMsg.user_id === currentUserId && (
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke={lastMsg.pending ? '#8696a0' : '#53bdeb'}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-3.5 w-3.5 shrink-0"
                          >
                            <path d="M2.5 10.5 6 14l7.5-7.5" />
                            {!lastMsg.pending && <path d="M8 14l7.5-7.5" />}
                          </svg>
                        )}
                        <span className="truncate">
                          {lastMsg && isGroup && lastMsg.user_id !== currentUserId
                            ? `~${lastMsg.sender_name}: ${previewText}`
                            : previewText}
                        </span>
                      </span>

                      {entry.unreadCount > 0 && (
                        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#25d366] px-1.5 text-[10.5px] font-extrabold text-[#111b21]">
                          {entry.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* ==================== RIGHT PANE: ACTIVE WHATSAPP CONVERSATION ==================== */}
      <section
        className={`${
          mobileShowChat ? 'flex' : 'hidden md:flex'
        } relative h-full min-w-0 flex-1 flex-col`}
      >
        {/* Conversation Header */}
        <div
          className={`flex h-[58px] shrink-0 items-center justify-between gap-3 border-b px-3.5 ${th.header}`}
        >
          <div className="flex min-w-0 items-center gap-3">
            {/* Back button on mobile */}
            <button
              type="button"
              aria-label="Kembali ke daftar chat"
              onClick={() => setMobileShowChat(false)}
              className={`flex h-9 w-9 items-center justify-center rounded-full md:hidden ${th.itemHover} ${th.textMain}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                className="h-5 w-5"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
              style={{
                backgroundColor:
                  activeEntry?.room_type === 'global' || activeEntry?.room_type === 'group'
                    ? '#008069'
                    : activeEntry?.room_type === 'self'
                    ? '#4a7c3a'
                    : getColorForName(activeEntry?.title || 'U'),
              }}
            >
              {activeEntry?.room_type === 'global' || activeEntry?.room_type === 'group' ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current">
                  <path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-2.67 0-8 1.34-8 4v2h10v-2c0-1.18.43-2.25 1.15-3.13A11.5 11.5 0 0 0 8 13Zm8 0c-.34 0-.7.02-1.08.06 1.24.89 2.08 2.08 2.08 3.94v2h7v-2c0-2.66-5.33-4-8-4Z" />
                </svg>
              ) : (
                getInitials(activeEntry?.title || 'U')
              )}
            </div>

            <div className="min-w-0">
              <div className={`truncate text-sm font-bold ${th.textMain}`}>
                {activeEntry?.title || 'Grup Tim Gudang'}
              </div>
              <div className={`flex items-center gap-1.5 truncate text-[11px] ${th.textMuted}`}>
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    realtimeConnected ? 'bg-[#25d366]' : 'bg-[#8696a0]'
                  }`}
                />
                <span>{activeEntry?.subtitle || 'Terhubung live'}</span>
              </div>
            </div>
          </div>

          {/* Right Header Controls: Search Inside Chat */}
          <div className="flex items-center gap-1.5">
            {inChatSearchOpen ? (
              <div
                className={`flex h-9 items-center gap-1.5 rounded-full px-3 ${th.inputField}`}
              >
                <input
                  type="text"
                  autoFocus
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  placeholder="Cari pesan..."
                  aria-label="Cari pesan di obrolan ini"
                  className="w-36 bg-transparent text-xs focus:outline-none sm:w-44"
                />
                <button
                  type="button"
                  aria-label="Tutup pencarian pesan"
                  onClick={() => {
                    setInChatSearchOpen(false);
                    setInChatSearch('');
                  }}
                  className={`text-xs font-bold ${th.textMuted}`}
                >
                  X
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="Cari pesan di obrolan ini"
                title="Cari pesan"
                onClick={() => setInChatSearchOpen(true)}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition ${th.itemHover} ${th.textMuted}`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4.5 w-4.5 fill-current"
                >
                  <path d="M10.5 3a7.5 7.5 0 1 0 4.65 13.38l4.23 4.24a1 1 0 0 0 1.42-1.42l-4.24-4.23A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Message Feed with WhatsApp Wallpaper */}
        <div
          className="flex-1 overflow-y-auto px-3 py-4 sm:px-8 lg:px-14"
          style={{
            backgroundColor: th.canvasBg,
            backgroundImage: th.pattern,
          }}
        >
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-1.5">
            {loading && activeRoomMessages.length === 0 ? (
              <div className={`py-12 text-center text-xs font-semibold ${th.textMuted}`}>
                Memuat percakapan...
              </div>
            ) : activeRoomMessages.length === 0 ? (
              <div className="mx-auto my-12 max-w-sm rounded-xl bg-black/25 px-5 py-4 text-center backdrop-blur-xs">
                <p className={`m-0 text-xs font-semibold ${th.textMain}`}>
                  {inChatSearch
                    ? `Tidak ada pesan cocok dengan "${inChatSearch}".`
                    : `Belum ada pesan di ${activeEntry?.title || 'obrolan ini'}.`}
                </p>
                {!inChatSearch && (
                  <p className={`mt-1 mb-0 text-[11px] ${th.textMuted}`}>
                    Kirim teks, tempel screenshot (Ctrl+V), lampirkan file, atau tandai nomor batch gudang.
                  </p>
                )}
              </div>
            ) : (
              activeRoomMessages.map((msg, idx) => {
                const isMine = msg.user_id === currentUserId;
                const isGroupRoom =
                  activeEntry?.room_type === 'global' ||
                  activeEntry?.room_type === 'group';
                const canDelete =
                  !msg.pending &&
                  (isMine || currentUserRole.toLowerCase() === 'admin');
                const currentDay = formatDayLabel(msg.created_at);
                const prevDay =
                  idx > 0 ? formatDayLabel(activeRoomMessages[idx - 1].created_at) : '';
                const showDay = currentDay && currentDay !== prevDay;
                const prevSameSender =
                  idx > 0 &&
                  !showDay &&
                  activeRoomMessages[idx - 1].user_id === msg.user_id;
                const batchLoc = msg.batch_ref
                  ? allActiveBatches[msg.batch_ref.toUpperCase()]
                  : null;

                return (
                  <React.Fragment key={msg.id}>
                    {showDay && (
                      <div className="my-2.5 flex justify-center">
                        <span
                          className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${th.datePill}`}
                        >
                          {currentDay}
                        </span>
                      </div>
                    )}

                    <div
                      className={`group flex w-full items-center gap-1.5 ${
                        isMine ? 'justify-end' : 'justify-start'
                      } ${prevSameSender ? 'mt-0' : 'mt-1.5'}`}
                    >
                      {/* Hover Actions on Left of Sent Bubble */}
                      {isMine && (
                        <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            aria-label="Balas pesan ini"
                            title="Balas"
                            onClick={() => {
                              setReplyTo(msg);
                              composerInputRef.current?.focus();
                            }}
                            className={`flex h-7 w-7 items-center justify-center rounded-full ${th.header} ${th.textMuted} hover:text-[#25d366]`}
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="h-3.5 w-3.5"
                            >
                              <path d="M9 17 4 12l5-5M4 12h11a5 5 0 0 1 5 5v2" />
                            </svg>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              aria-label="Hapus pesan"
                              title="Hapus"
                              onClick={() => onDeleteMessage(msg.id)}
                              className={`flex h-7 w-7 items-center justify-center rounded-full ${th.header} ${th.textMuted} hover:text-red-400`}
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                className="h-3.5 w-3.5"
                              >
                                <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                              </svg>
                            </button>
                          )}
                        </div>
                      )}

                      {/* WhatsApp Bubble */}
                      <article
                        className={`relative max-w-[82%] rounded-xl px-2.5 py-1.5 shadow-xs sm:max-w-[68%] ${
                          isMine
                            ? `rounded-tr-xs ${th.sentBubble}`
                            : `rounded-tl-xs ${th.recvBubble}`
                        } ${msg.pending ? 'opacity-75' : ''}`}
                      >
                        {/* Sender name in Group chats */}
                        {!isMine && isGroupRoom && !prevSameSender && (
                          <div
                            className="mb-0.5 text-[11.5px] font-bold"
                            style={{ color: getColorForName(msg.sender_name) }}
                          >
                            {msg.sender_name}{' '}
                            <span className="text-[10px] font-normal opacity-75">
                              ({msg.sender_role})
                            </span>
                          </div>
                        )}

                        {/* Quoted Reply Block (Exact match to WhatsApp screenshot) */}
                        {msg.reply_to_preview && (
                          <div
                            className={`mb-1.5 rounded-md border-l-4 border-[#f472b6] px-2.5 py-1 text-[11px] ${th.quoteBg}`}
                          >
                            <div className="font-bold text-[#f472b6]">
                              {msg.reply_to_sender || 'Pesan'}
                            </div>
                            <div className={`truncate ${th.textMuted}`}>
                              {msg.reply_to_preview}
                            </div>
                          </div>
                        )}

                        {/* Inline Image or File Attachment */}
                        {msg.attachment_url && msg.attachment_type === 'image' && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImg({
                                url: msg.attachment_url!,
                                name: msg.attachment_name || 'Gambar',
                              })
                            }
                            className="mb-1.5 block overflow-hidden rounded-lg"
                          >
                            <img
                              src={msg.attachment_url}
                              alt={msg.attachment_name || 'Lampiran gambar'}
                              className="max-h-64 w-auto max-w-full rounded-lg object-cover"
                            />
                          </button>
                        )}

                        {msg.attachment_url && msg.attachment_type !== 'image' && (
                          <a
                            href={msg.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                            className={`mb-1.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold ${th.quoteBg}`}
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="h-4 w-4 shrink-0 text-[#25d366]"
                            >
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                              <path d="M14 2v6h6" />
                            </svg>
                            <span className="truncate underline">
                              {msg.attachment_name || 'Unduh lampiran'}
                            </span>
                          </a>
                        )}

                        {/* Optional Batch Tag Chip */}
                        {msg.batch_ref && (
                          <button
                            type="button"
                            onClick={() => onJumpToBatch(msg.batch_ref!)}
                            title="Lihat posisi batch di menu EYE"
                            className="mb-1 inline-flex items-center gap-1.5 rounded-md bg-black/20 px-2 py-0.5 text-[11px] font-bold text-[#25d366] hover:bg-black/30"
                          >
                            <span>#{msg.batch_ref}</span>
                            {batchLoc && (
                              <span className="text-[10px] opacity-85">({batchLoc})</span>
                            )}
                          </button>
                        )}

                        {/* Message Body + Inline Timestamp & Checkmarks */}
                        <div className="flex flex-wrap items-end justify-end gap-x-2.5 gap-y-0.5">
                          {msg.message && (
                            <p className="m-0 mr-auto text-[13.5px] leading-snug break-words whitespace-pre-wrap">
                              {msg.message}
                            </p>
                          )}
                          <span
                            className={`ml-auto inline-flex items-center gap-1 pt-0.5 text-[10px] leading-none ${
                              darkTheme ? 'text-[#aebac1]' : 'text-[#667781]'
                            }`}
                          >
                            {formatTime(msg.created_at)}
                            {isMine && (
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke={msg.pending ? '#aebac1' : '#53bdeb'}
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-3.5 w-3.5"
                              >
                                <path d="M2.5 10.5 6 14l7.5-7.5" />
                                {!msg.pending && <path d="M8 14l7.5-7.5" />}
                              </svg>
                            )}
                          </span>
                        </div>
                      </article>

                      {/* Hover Actions on Right of Received Bubble */}
                      {!isMine && (
                        <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            aria-label="Balas pesan ini"
                            title="Balas"
                            onClick={() => {
                              setReplyTo(msg);
                              composerInputRef.current?.focus();
                            }}
                            className={`flex h-7 w-7 items-center justify-center rounded-full ${th.header} ${th.textMuted} hover:text-[#25d366]`}
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className="h-3.5 w-3.5"
                            >
                              <path d="M9 17 4 12l5-5M4 12h11a5 5 0 0 1 5 5v2" />
                            </svg>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              aria-label="Hapus pesan"
                              title="Hapus"
                              onClick={() => onDeleteMessage(msg.id)}
                              className={`flex h-7 w-7 items-center justify-center rounded-full ${th.header} ${th.textMuted} hover:text-red-400`}
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                className="h-3.5 w-3.5"
                              >
                                <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                              </svg>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })
            )}
            <div ref={feedEndRef} />
          </div>
        </div>

        {/* Reply / Pending File / Batch Preview Strip Above Composer */}
        {(replyTo || pendingFile || attachedBatch) && (
          <div className={`shrink-0 border-t px-4 py-2 ${th.header}`}>
            <div className="mx-auto flex max-w-4xl flex-col gap-1.5">
              {replyTo && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg border-l-4 border-[#25d366] px-3 py-1.5 text-xs ${th.quoteBg}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#25d366]">
                      Membalas{' '}
                      {replyTo.user_id === currentUserId ? 'Anda' : replyTo.sender_name}
                    </div>
                    <div className={`truncate ${th.textMuted}`}>
                      {replyTo.message || replyTo.attachment_name || 'Lampiran'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Batal balas pesan"
                    onClick={() => setReplyTo(null)}
                    className={`px-1.5 text-xs font-bold ${th.textMuted}`}
                  >
                    X
                  </button>
                </div>
              )}

              {pendingFile && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs ${th.quoteBg}`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {pendingFile.previewUrl && (
                      <img
                        src={pendingFile.previewUrl}
                        alt="Pratinjau"
                        className="h-10 w-10 rounded object-cover"
                      />
                    )}
                    <span className={`truncate font-semibold ${th.textMain}`}>
                      {pendingFile.file.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Hapus lampiran"
                    onClick={() => {
                      if (pendingFile.previewUrl) {
                        URL.revokeObjectURL(pendingFile.previewUrl);
                      }
                      setPendingFile(null);
                    }}
                    className={`px-1.5 text-xs font-bold ${th.textMuted}`}
                  >
                    X
                  </button>
                </div>
              )}

              {attachedBatch && (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-md bg-[#005c4b] px-2.5 py-1 text-xs font-bold text-[#e9edef]">
                    <span>Batch: {attachedBatch}</span>
                    <button
                      type="button"
                      aria-label="Hapus tag batch"
                      onClick={() => setAttachedBatch(null)}
                      className="text-xs font-black"
                    >
                      X
                    </button>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bottom WhatsApp Composer Bar */}
        <div className={`shrink-0 border-t px-3 py-2 ${th.header}`}>
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex max-w-4xl items-end gap-2"
          >
            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.xlsx,.xls,.csv,.doc,.docx,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) attachSelectedFile(f);
                e.target.value = '';
              }}
            />

            {/* Paperclip Attachment Button */}
            <button
              type="button"
              aria-label="Lampirkan foto atau file"
              title="Lampirkan foto / file (atau paste screenshot Ctrl+V)"
              onClick={() => fileInputRef.current?.click()}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${th.itemHover} ${th.textMuted}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>

            {/* Optional Batch Tag Button */}
            <div ref={batchPickerRef} className="relative">
              <button
                type="button"
                aria-label="Tandai nomor batch gudang"
                title="Tandai nomor batch"
                onClick={() => setBatchPickerOpen((v) => !v)}
                className={`flex h-10 items-center justify-center rounded-full px-2.5 text-xs font-bold transition ${
                  attachedBatch || batchPickerOpen
                    ? 'bg-[#25d366] text-[#111b21]'
                    : `${th.itemHover} ${th.textMuted}`
                }`}
              >
                #
              </button>

              {batchPickerOpen && (
                <div
                  className={`absolute bottom-12 left-0 z-40 w-64 rounded-xl border p-2 shadow-xl ${th.sidebar}`}
                >
                  <input
                    type="text"
                    autoFocus
                    value={batchSearch}
                    onChange={(e) => setBatchSearch(e.target.value)}
                    placeholder="Cari batch..."
                    className={`mb-1.5 h-8 w-full rounded-lg px-2.5 text-xs font-bold focus:outline-none ${th.inputField}`}
                  />
                  <div className="max-h-44 overflow-y-auto">
                    {filteredBatches.length > 0 ? (
                      filteredBatches.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setAttachedBatch(b);
                            setBatchPickerOpen(false);
                            setBatchSearch('');
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold ${th.itemHover} ${th.textMain}`}
                        >
                          <span className="truncate">{b}</span>
                          <span className={`ml-2 shrink-0 text-[10px] ${th.textMuted}`}>
                            {allActiveBatches[b.toUpperCase()] || '-'}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className={`px-2 py-2 text-xs ${th.textMuted}`}>
                        Batch tidak ditemukan.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Multiline Message Input (Enter sends, Shift+Enter newline, Ctrl+V pastes image) */}
            <textarea
              ref={composerInputRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={handlePasteInComposer}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Ketik pesan..."
              aria-label="Ketik pesan"
              className={`max-h-28 min-h-[40px] flex-1 resize-none rounded-xl px-3.5 py-2.5 text-sm leading-snug focus:outline-none ${th.inputField}`}
            />

            {/* Send Button */}
            <button
              type="submit"
              disabled={uploadingFile || (!draft.trim() && !pendingFile)}
              aria-label="Kirim pesan"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25d366] text-[#111b21] transition hover:brightness-105 active:scale-95 disabled:opacity-40"
            >
              {uploadingFile ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#111b21] border-t-transparent" />
              ) : (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5 translate-x-0.5 fill-current"
                >
                  <path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2 .01 7Z" />
                </svg>
              )}
            </button>
          </form>
        </div>
      </section>

      {/* ==================== MODAL: CHAT BARU / BUAT GRUP ==================== */}
      {newChatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Tutup modal chat baru"
            onClick={() => setNewChatModalOpen(false)}
            className="fixed inset-0 bg-black/60"
          />
          <div
            className={`relative z-10 flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl ${th.sidebar}`}
          >
            <div className={`flex items-center justify-between border-b px-4 py-3 ${th.header}`}>
              <h2 className={`m-0 text-sm font-bold ${th.textMain}`}>
                Chat Baru & Buat Grup
              </h2>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setNewChatModalOpen(false)}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${th.itemHover} ${th.textMuted}`}
              >
                X
              </button>
            </div>

            {/* Switch DM vs Buat Grup */}
            <div className={`grid grid-cols-2 gap-1.5 border-b p-2.5 ${th.borderSub}`}>
              <button
                type="button"
                onClick={() => setNewChatTab('DM')}
                className={`h-9 rounded-lg text-xs font-bold transition ${
                  newChatTab === 'DM'
                    ? 'bg-[#25d366] text-[#111b21]'
                    : `${th.inputWrap} ${th.textMuted}`
                }`}
              >
                Chat Pribadi (DM)
              </button>
              <button
                type="button"
                onClick={() => setNewChatTab('GROUP')}
                className={`h-9 rounded-lg text-xs font-bold transition ${
                  newChatTab === 'GROUP'
                    ? 'bg-[#25d366] text-[#111b21]'
                    : `${th.inputWrap} ${th.textMuted}`
                }`}
              >
                Buat Grup Baru
              </button>
            </div>

            {newChatTab === 'DM' ? (
              <div className="flex-1 overflow-y-auto p-2.5">
                {contacts.length === 0 ? (
                  <p className={`py-8 text-center text-xs ${th.textMuted}`}>
                    Belum ada pengguna lain terdaftar.
                  </p>
                ) : (
                  contacts.map((c) => {
                    const isSelf = c.id === currentUserId;
                    const targetRoomId = buildDmRoomId(currentUserId, c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setActiveRoomId(targetRoomId);
                          setMobileShowChat(true);
                          setNewChatModalOpen(false);
                        }}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${th.itemHover}`}
                      >
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                          style={{
                            backgroundColor: isSelf
                              ? '#4a7c3a'
                              : getColorForName(c.display_name),
                          }}
                        >
                          {getInitials(c.display_name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className={`truncate text-sm font-semibold ${th.textMain}`}>
                            {c.display_name} {isSelf ? '(Anda)' : ''}
                          </div>
                          <div className={`text-[11px] uppercase ${th.textMuted}`}>
                            {c.role} · @{c.email_handle}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <form
                onSubmit={handleCreateGroup}
                className="flex flex-1 flex-col overflow-hidden p-3.5"
              >
                <label
                  htmlFor="wa-new-group-name"
                  className={`mb-1 block text-xs font-bold ${th.textMuted}`}
                >
                  Nama Grup
                </label>
                <input
                  id="wa-new-group-name"
                  type="text"
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Contoh: Tim Shift 1, Grup Stuffing..."
                  className={`mb-3 h-10 w-full rounded-xl px-3 text-sm font-medium focus:outline-none ${th.inputField}`}
                />

                <div className={`mb-1.5 text-xs font-bold ${th.textMuted}`}>
                  Pilih Anggota Grup (Anda otomatis bergabung)
                </div>
                <div className="flex-1 overflow-y-auto">
                  {contacts
                    .filter((c) => c.id !== currentUserId)
                    .map((c) => {
                      const checked = selectedGroupMembers.has(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedGroupMembers((prev) => {
                              const next = new Set(prev);
                              if (next.has(c.id)) next.delete(c.id);
                              else next.add(c.id);
                              return next;
                            });
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition ${th.itemHover}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-extrabold text-white"
                              style={{ backgroundColor: getColorForName(c.display_name) }}
                            >
                              {getInitials(c.display_name)}
                            </div>
                            <div>
                              <div className={`text-xs font-bold ${th.textMain}`}>
                                {c.display_name}
                              </div>
                              <div className={`text-[10px] uppercase ${th.textMuted}`}>
                                {c.role}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-black ${
                              checked
                                ? 'border-[#25d366] bg-[#25d366] text-[#111b21]'
                                : 'border-[#8696a0]'
                            }`}
                          >
                            {checked && (
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-3 w-3"
                              >
                                <path d="M3 8.5 6.5 12 13 4.5" />
                              </svg>
                            )}
                          </span>
                        </button>
                      );
                    })}
                </div>

                <button
                  type="submit"
                  disabled={creatingRoom || !newGroupName.trim()}
                  className="mt-3 h-10 w-full rounded-xl bg-[#25d366] text-xs font-extrabold text-[#111b21] uppercase transition hover:brightness-105 disabled:opacity-40"
                >
                  {creatingRoom ? 'Membuat Grup...' : 'Buat Grup'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== IMAGE LIGHTBOX PREVIEW ==================== */}
      {lightboxImg && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4">
          <button
            type="button"
            aria-label="Tutup pratinjau gambar"
            onClick={() => setLightboxImg(null)}
            className="fixed inset-0 bg-black/85"
          />
          <div className="relative z-10 mb-3 flex w-full max-w-4xl items-center justify-between text-white">
            <span className="truncate text-xs font-bold">{lightboxImg.name}</span>
            <button
              type="button"
              onClick={() => setLightboxImg(null)}
              className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
            >
              Tutup (Esc)
            </button>
          </div>
          <img
            src={lightboxImg.url}
            alt={lightboxImg.name}
            className="relative z-10 max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </main>
  );
}
