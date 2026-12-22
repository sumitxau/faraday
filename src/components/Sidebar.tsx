import { useEffect, useRef, useState } from 'react';
import { Check, MessageSquare, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { ChatRecord } from '../types/chat';

export interface SidebarProps {
  open: boolean;
  overlay: boolean;
  chats: ChatRecord[];
  activeChatId: string | null;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (chatId: string, title: string) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onClose: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Sidebar({
  open,
  overlay,
  chats,
  activeChatId,
  searchQuery,
  onSearchChange,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onClose,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setConfirmDeleteId(null);
    }
  }, [open]);

  const startRename = (chat: ChatRecord) => {
    setConfirmDeleteId(null);
    setEditingId(chat.id);
    setEditingTitle(chat.title);
  };

  const commitRename = async () => {
    if (!editingId) return;
    const id = editingId;
    const nextTitle = editingTitle.trim();
    setEditingId(null);
    if (nextTitle) {
      await onRenameChat(id, nextTitle);
    }
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const sidebarContent = (
    <div className="flex h-full w-[264px] shrink-0 flex-col border-r bg-[var(--surface)] text-[var(--text)]">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight">Faraday</span>
          <span className="rounded border px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            LOCAL
          </span>
        </div>
        {overlay && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="faraday-btn flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* New Chat Button */}
      <div className="p-2.5 pb-1.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (overlay) onClose();
          }}
          className="faraday-btn flex w-full items-center justify-between rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--muted)]"
        >
          <span className="flex items-center gap-2">
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </span>
          <kbd className="rounded border px-1 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Search */}
      <div className="px-2.5 pb-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search chats..."
            aria-label="Search chats"
            className="w-full rounded-md border bg-[var(--bg)] py-1.5 pl-8 pr-7 text-xs placeholder:text-[var(--muted)] focus:border-[var(--muted)] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {chats.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-3 py-10 text-center">
            <MessageSquare className="h-4 w-4 text-[var(--muted)]" />
            <p className="text-xs text-[var(--muted)]">
              {searchQuery.trim() ? 'No matching chats' : 'No chats yet'}
            </p>
          </div>
        ) : (
          <ul className="space-y-0.5" role="list">
            {chats.map((chat) => {
              const isActive = chat.id === activeChatId;
              const isEditing = editingId === chat.id;
              const isConfirmingDelete = confirmDeleteId === chat.id;

              return (
                <li
                  key={chat.id}
                  className={`group relative rounded-md border transition-colors ${
                    isActive
                      ? 'border-[var(--border)] bg-[var(--bg)]'
                      : 'border-transparent hover:bg-[var(--bg)]/60'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1 p-1.5">
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commitRename();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelRename();
                          }
                        }}
                        onBlur={() => {
                          void commitRename();
                        }}
                        aria-label="Rename chat"
                        className="min-w-0 flex-1 rounded border bg-[var(--bg)] px-1.5 py-1 text-xs focus:border-[var(--muted)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void commitRename()}
                        aria-label="Save title"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={cancelRename}
                        aria-label="Cancel rename"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onSelectChat(chat.id);
                          if (overlay) onClose();
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-medium leading-snug">{chat.title}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
                          <span className="truncate font-mono">
                            {chat.model || 'No model'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0">{formatRelativeTime(chat.updatedAt)}</span>
                        </div>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteChat(chat.id);
                            }}
                            aria-label={`Confirm delete ${chat.title}`}
                            title="Confirm delete"
                            className="flex h-6 w-6 items-center justify-center rounded border bg-[var(--text)] text-[var(--bg)]"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            aria-label="Cancel delete"
                            title="Cancel"
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => startRename(chat)}
                            aria-label={`Rename ${chat.title}`}
                            title="Rename"
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(chat.id)}
                            aria-label={`Delete ${chat.title}`}
                            title="Delete"
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer count */}
      <div className="border-t px-3 py-2 text-[10px] text-[var(--muted)]">
        <span className="font-mono">
          {chats.length} {chats.length === 1 ? 'chat' : 'chats'} stored locally
        </span>
      </div>
    </div>
  );

  if (overlay) {
    return (
      <div
        className={`fixed inset-0 z-40 flex transition-opacity duration-200 ${
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!open}
      >
        <div
          className="absolute inset-0 bg-black/30"
          onClick={onClose}
        />
        <aside
          className={`relative z-10 h-full transition-transform duration-200 ease-out ${
            open ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarContent}
        </aside>
      </div>
    );
  }

  return (
    <aside
      className={`h-full shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
        open ? 'w-[264px]' : 'w-0'
      }`}
      aria-hidden={!open}
    >
      {sidebarContent}
    </aside>
  );
}
