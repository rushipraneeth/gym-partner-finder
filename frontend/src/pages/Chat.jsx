import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import api from '../services/api';
import socketService from '../services/socket';
import PageHeader from '../components/common/PageHeader';
import UserAvatar from '../components/common/UserAvatar';
import Button from '../components/Button';
import Input from '../components/Input';
import Loader from '../components/Loader';
import EmptyState from '../components/common/EmptyState';
import ConfirmDialog from '../components/common/ConfirmDialog';
import {
  MessageSquare,
  Search,
  Send,
  ChevronLeft,
  CheckCheck,
  Shield,
  UserMinus,
} from '../components/common/Icons';
import './Chat.css';

const formatMessageTime = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const formatConversationDate = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const Chat = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConvId = searchParams.get('c');

  const currentUserId = user?.id || user?._id;

  const [connections, setConnections] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [activePartner, setActivePartner] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false);
  const [unreadNewMessageNotice, setUnreadNewMessageNotice] = useState(false);
  const [conversationLastMessages, setConversationLastMessages] = useState({});
  const [socketConnected, setSocketConnected] = useState(false);
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [removingPartner, setRemovingPartner] = useState(false);

  const messagesEndRef = useRef(null);
  const chatMessagesContainerRef = useRef(null);
  const textareaRef = useRef(null);
  const activeConversationRef = useRef(null);
  const activePartnerRef = useRef(null);

  useEffect(() => {
    activeConversationRef.current = activeConversation;
  }, [activeConversation]);

  useEffect(() => {
    activePartnerRef.current = activePartner;
  }, [activePartner]);

  const getPartnerFromConnection = useCallback(
    (conn) => {
      if (!conn) return null;
      return conn.user1?._id === currentUserId ? conn.user2 : conn.user1;
    },
    [currentUserId]
  );

  // Initialize Socket connection
  useEffect(() => {
    const socket = socketService.connect();
    setSocketConnected(Boolean(socket?.connected));

    const handleConnect = () => setSocketConnected(true);
    const handleDisconnect = () => setSocketConnected(false);

    const handleReceiveMessage = (message) => {
      const currentConvId = activeConversationRef.current?.id;
      const incomingConvId =
        typeof message.conversationId === 'object'
          ? message.conversationId?._id
          : message.conversationId;

      if (currentConvId && incomingConvId === currentConvId) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === message._id)) {
            return prev;
          }
          return [...prev, message];
        });

        const container = chatMessagesContainerRef.current;
        if (container) {
          const isNearBottom =
            container.scrollHeight - container.scrollTop - container.clientHeight < 120;
          if (!isNearBottom) {
            setUnreadNewMessageNotice(true);
          }
        }
      }

      const partnerId = activePartnerRef.current?._id;
      if (partnerId && incomingConvId === currentConvId) {
        setConversationLastMessages((prev) => ({
          ...prev,
          [partnerId]: {
            text: message.text,
            createdAt: message.createdAt || new Date().toISOString(),
          },
        }));
      }
    };

    const handleChatError = (err) => {
      addToast(err.message || 'Chat error occurred', 'error');
    };

    socket?.on('connect', handleConnect);
    socket?.on('disconnect', handleDisconnect);
    socketService.onReceiveMessage(handleReceiveMessage);
    socketService.onChatError(handleChatError);

    return () => {
      socket?.off('connect', handleConnect);
      socket?.off('disconnect', handleDisconnect);
      socketService.offReceiveMessage(handleReceiveMessage);
      socketService.offChatError(handleChatError);
      socketService.disconnect();
    };
  }, [addToast]);

  // Select partner to chat with
  const handleSelectPartner = useCallback(
    async (partner) => {
      if (!partner?._id) return;
      setActivePartner(partner);
      setLoadingMessages(true);
      setMessages([]);
      try {
        const res = await api.post('/api/conversations', { otherUserId: partner._id });
        if (res.data.success) {
          const conv = res.data.conversation;
          setActiveConversation({
            id: conv._id,
            partnerId: partner._id,
          });
          setSearchParams({ c: conv._id }, { replace: true });

          socketService.joinConversation(conv._id);

          const msgRes = await api.get(`/api/messages/${conv._id}`);
          if (msgRes.data.success) {
            const fetchedMsgs = msgRes.data.messages || [];
            setMessages(fetchedMsgs);

            if (fetchedMsgs.length > 0) {
              const last = fetchedMsgs[fetchedMsgs.length - 1];
              setConversationLastMessages((prev) => ({
                ...prev,
                [partner._id]: {
                  text: last.text,
                  createdAt: last.createdAt,
                },
              }));
            }
          }
        }
      } catch (error) {
        addToast(error.message || 'Failed to open conversation', 'error');
      } finally {
        setLoadingMessages(false);
      }
    },
    [addToast, setSearchParams]
  );

  // Open conversation directly by ID (e.g. /chat?c=...)
  const handleOpenConversationById = useCallback(
    async (convId, connsList) => {
      setLoadingMessages(true);
      try {
        const convRes = await api.get(`/api/conversations/${convId}`);
        let resolvedPartner = null;

        if (convRes.data.success && convRes.data.conversation) {
          const participants = convRes.data.conversation.participants || [];
          resolvedPartner = participants.find(
            (p) => (p._id || p).toString() !== currentUserId?.toString()
          );
        }

        if (!resolvedPartner && connsList?.length > 0) {
          resolvedPartner = getPartnerFromConnection(connsList[0]);
        }

        if (resolvedPartner && typeof resolvedPartner === 'object') {
          setActivePartner(resolvedPartner);
        }

        setActiveConversation({
          id: convId,
          partnerId: resolvedPartner?._id,
        });

        socketService.joinConversation(convId);

        const res = await api.get(`/api/messages/${convId}`);
        if (res.data.success) {
          const msgs = res.data.messages || [];
          setMessages(msgs);

          if (msgs.length > 0 && resolvedPartner?._id) {
            const lastMsg = msgs[msgs.length - 1];
            setConversationLastMessages((prev) => ({
              ...prev,
              [resolvedPartner._id]: {
                text: lastMsg.text,
                createdAt: lastMsg.createdAt,
              },
            }));
          }
        }
      } catch (err) {
        // Fallback: if ?c= is stale, select the current connected partner if available
        if (connsList?.length > 0) {
          const fallbackPartner = getPartnerFromConnection(connsList[0]);
          if (fallbackPartner) {
            await handleSelectPartner(fallbackPartner);
            return;
          }
        }
        addToast(err.message || 'Could not load conversation', 'error');
      } finally {
        setLoadingMessages(false);
      }
    },
    [addToast, currentUserId, getPartnerFromConnection, handleSelectPartner]
  );

  // Load Connections once user is ready
  useEffect(() => {
    if (!currentUserId) return;

    const fetchConnections = async () => {
      setLoading(true);
      try {
        const res = await api.get('/api/partner-requests/connections');
        if (res.data.success) {
          const list = res.data.connections || [];
          setConnections(list);

          if (list.length === 0) {
            setActiveConversation(null);
            setActivePartner(null);
            setMessages([]);
            return;
          }

          if (initialConvId) {
            await handleOpenConversationById(initialConvId, list);
          } else {
            const firstPartner = getPartnerFromConnection(list[0]);
            if (firstPartner) {
              await handleSelectPartner(firstPartner);
            }
          }
        }
      } catch (error) {
        addToast('Failed to load chat conversations', 'error');
      } finally {
        setLoading(false);
      }
    };

    fetchConnections();
  }, [currentUserId]);

  // Scroll to bottom logic
  const scrollToBottom = useCallback((behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
    setUnreadNewMessageNotice(false);
  }, []);

  const handleScroll = () => {
    const container = chatMessagesContainerRef.current;
    if (!container) return;
    const isNearBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight < 80;
    setIsUserScrolledUp(!isNearBottom);
    if (isNearBottom) {
      setUnreadNewMessageNotice(false);
    }
  };

  useEffect(() => {
    if (!isUserScrolledUp) {
      scrollToBottom('smooth');
    }
  }, [messages, isUserScrolledUp, scrollToBottom]);

  // Send message reliably via REST (persists + broadcasts via Socket.IO)
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    const trimmed = newMessage.trim();
    if (!trimmed || !activeConversation?.id || sending) return;

    setSending(true);
    setNewMessage('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    try {
      const res = await api.post('/api/messages', {
        conversationId: activeConversation.id,
        text: trimmed,
      });

      if (res.data.success && res.data.data) {
        const savedMsg = res.data.data;
        setMessages((prev) => {
          if (prev.some((m) => m._id === savedMsg._id)) {
            return prev;
          }
          return [...prev, savedMsg];
        });

        const partnerId = activePartner?._id || activeConversation.partnerId;
        if (partnerId) {
          setConversationLastMessages((prev) => ({
            ...prev,
            [partnerId]: {
              text: savedMsg.text,
              createdAt: savedMsg.createdAt || new Date().toISOString(),
            },
          }));
        }
        scrollToBottom('smooth');
      }
    } catch (error) {
      setNewMessage(trimmed);
      addToast(error.message || 'Failed to send message', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRemoveActivePartner = async () => {
    const conn = connections.find((c) => {
      const p = getPartnerFromConnection(c);
      return p?._id === activePartner?._id;
    }) || connections[0];

    if (!conn) return;
    setRemovingPartner(true);
    try {
      const res = await api.delete(`/api/partner-requests/connections/${conn._id}`);
      if (res.data.success) {
        addToast(`Removed ${activePartner?.username || 'partner'} as your partner.`, 'info');
        setShowRemoveDialog(false);
        setConnections([]);
        setActiveConversation(null);
        setActivePartner(null);
        setMessages([]);
        setSearchParams({}, { replace: true });
      }
    } catch (error) {
      addToast(error.message || 'Failed to remove partner', 'error');
    } finally {
      setRemovingPartner(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleTextareaChange = (e) => {
    setNewMessage(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const filteredConnections = connections.filter((conn) => {
    const partner = getPartnerFromConnection(conn);
    return (partner?.username || '').toLowerCase().includes(searchQuery.toLowerCase());
  });

  if (loading) return <Loader text="Loading messaging workspace..." />;

  const isMobileDetailOpen = !!activeConversation && window.innerWidth <= 768;

  return (
    <div className="chat-page-view animate-fade-in">
      <PageHeader
        title="Messages"
        description="Real-time communication with your connected workout partner."
        badge={
          <span className={`badge ${socketConnected ? 'badge-success' : 'badge-neutral'}`}>
            <span className="badge-dot" /> {socketConnected ? 'Live Connected' : 'Direct Sync'}
          </span>
        }
      />

      {connections.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No conversations yet"
          description="You can chat once a partner request has been accepted. Connect with a partner from your gym to start messaging."
          action={
            <Button variant="primary" onClick={() => navigate('/matches')}>
              Find Workout Partners
            </Button>
          }
        />
      ) : (
        <div className="card chat-workspace-container">
          {/* Conversation Sidebar (Panel 1) */}
          <div className={`chat-sidebar-pane ${isMobileDetailOpen ? 'mobile-hidden' : ''}`}>
            <div className="chat-sidebar-header">
              <h3 style={{ fontSize: '0.9375rem', fontWeight: 600, margin: 0 }}>Conversations</h3>
              <span className="badge badge-neutral" style={{ fontSize: '0.6875rem' }}>
                {connections.length}
              </span>
            </div>

            <div className="chat-search-wrap">
              <Input
                icon={Search}
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ margin: 0 }}
              />
            </div>

            <div className="conversations-scroll-list">
              {filteredConnections.length === 0 ? (
                <div className="text-center py-6 px-4">
                  <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                    No conversations match "{searchQuery}"
                  </p>
                </div>
              ) : (
                filteredConnections.map((conn) => {
                  const partner = getPartnerFromConnection(conn);
                  if (!partner) return null;
                  const isActive = activePartner?._id === partner._id;
                  const lastMessageInfo = conversationLastMessages[partner._id] || {};

                  return (
                    <div
                      key={conn._id}
                      className={`conversation-item-row ${isActive ? 'active' : ''}`}
                      onClick={() => handleSelectPartner(partner)}
                      role="button"
                      tabIndex={0}
                    >
                      <UserAvatar name={partner.username} size="md" isOnline />
                      <div className="conversation-meta min-w-0">
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <h4 className="conversation-name truncate">{partner.username}</h4>
                          {lastMessageInfo.createdAt && (
                            <span className="conversation-time">
                              {formatConversationDate(lastMessageInfo.createdAt)}
                            </span>
                          )}
                        </div>
                        <p className="conversation-preview truncate">
                          {lastMessageInfo.text || 'Click to coordinate workouts...'}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Chat Conversation (Panel 2) */}
          <div className={`chat-main-pane ${!isMobileDetailOpen ? 'mobile-visible-desktop' : ''}`}>
            {activeConversation ? (
              <div className="chat-thread-wrapper">
                {/* Chat Header */}
                <div className="chat-thread-header">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      className="chat-mobile-back-btn"
                      onClick={() => setActiveConversation(null)}
                      aria-label="Back to conversations"
                    >
                      <ChevronLeft size={20} />
                    </button>

                    <UserAvatar name={activePartner?.username || 'Partner'} size="md" isOnline />
                    <div className="min-w-0">
                      <h4 className="active-partner-name truncate" style={{ margin: 0 }}>
                        {activePartner?.username || 'Gym Partner'}
                      </h4>
                      <span className="active-partner-status">
                        <span className="badge-dot" style={{ backgroundColor: 'var(--success)' }} />
                        Active workout partner
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="badge badge-neutral" style={{ fontSize: '0.75rem' }}>
                      <Shield size={12} /> Safe Chat
                    </span>
                    <Button
                      variant="outline-danger"
                      size="sm"
                      onClick={() => setShowRemoveDialog(true)}
                      title="Remove current partner"
                    >
                      <UserMinus size={14} /> Remove Partner
                    </Button>
                  </div>
                </div>

                {/* Messages Body */}
                <div
                  className="chat-thread-messages"
                  ref={chatMessagesContainerRef}
                  onScroll={handleScroll}
                >
                  {loadingMessages ? (
                    <Loader text="Loading message history..." />
                  ) : messages.length === 0 ? (
                    <div className="chat-empty-thread text-center">
                      <div className="chat-empty-icon mb-3">
                        <MessageSquare size={28} color="var(--primary)" />
                      </div>
                      <h4 style={{ fontSize: '0.9375rem', marginBottom: '0.25rem' }}>
                        Start your conversation with {activePartner?.username || 'your partner'}
                      </h4>
                      <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                        Coordinate meeting times, spotter assistance, and exercise splits.
                      </p>
                    </div>
                  ) : (
                    <div className="messages-stream flex flex-col gap-3">
                      {messages.map((msg, index) => {
                        const senderIdStr =
                          typeof msg.senderId === 'object' ? msg.senderId?._id : msg.senderId;
                        const isMe = senderIdStr === currentUserId;

                        return (
                          <div
                            key={msg._id || index}
                            className={`message-bubble-row ${isMe ? 'is-me' : 'is-partner'}`}
                          >
                            {!isMe && (
                              <UserAvatar
                                name={activePartner?.username || 'P'}
                                size="xs"
                                className="message-sender-avatar"
                              />
                            )}
                            <div className="message-bubble-wrapper">
                              <div className="message-bubble-content">{msg.text}</div>
                              <span className="message-timestamp">
                                {formatMessageTime(msg.createdAt)}
                                {isMe && <CheckCheck size={12} className="ml-1 text-primary" />}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={messagesEndRef} />
                    </div>
                  )}

                  {unreadNewMessageNotice && (
                    <button
                      className="chat-new-message-floating-pill"
                      onClick={() => scrollToBottom('smooth')}
                    >
                      ↓ New message received
                    </button>
                  )}
                </div>

                {/* Message Composer */}
                <div className="chat-thread-composer">
                  <form onSubmit={handleSendMessage} className="composer-form">
                    <textarea
                      ref={textareaRef}
                      className="composer-textarea"
                      placeholder={`Message ${activePartner?.username || 'partner'}... (Enter to send, Shift + Enter for new line)`}
                      value={newMessage}
                      onChange={handleTextareaChange}
                      onKeyDown={handleKeyDown}
                      rows={1}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      className="composer-send-btn"
                      disabled={!newMessage.trim() || sending}
                      title="Send message"
                    >
                      <Send size={15} />
                    </Button>
                  </form>
                </div>
              </div>
            ) : (
              <div className="chat-no-selection-placeholder flex flex-col items-center justify-center text-center p-8">
                <div className="no-selection-icon mb-3">
                  <MessageSquare size={32} color="var(--text-muted)" />
                </div>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                  Select a partner to chat
                </h3>
                <p style={{ fontSize: '0.84375rem', color: 'var(--text-muted)', maxWidth: '300px' }}>
                  Choose your active partner from the left sidebar to coordinate gym sessions in real time.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showRemoveDialog}
        onClose={() => setShowRemoveDialog(false)}
        onConfirm={handleRemoveActivePartner}
        title={`Remove ${activePartner?.username || 'partner'}?`}
        message="You can only have one gym partner at a time. Removing this partner will end your connection and allow both of you to match with someone else."
        confirmText="Remove Partner"
        variant="danger"
        loading={removingPartner}
      />
    </div>
  );
};

export default Chat;
