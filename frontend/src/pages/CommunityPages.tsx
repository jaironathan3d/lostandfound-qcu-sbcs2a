import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PublicFooter, PublicHeader } from '../components/PublicNavigation';
import { useAuth } from '../lib/AuthContext';
import { apiRequest, resolveApiUrl } from '../lib/apiClient';
import { submitOnEnter } from '../lib/submitOnEnter';
import type { ItemStatus } from '../lib/itemData';
import './CommunityPages.css';

type ReportMedia = {
  id: string;
  url: string;
  type: 'IMAGE' | 'VIDEO';
  fileName: string | null;
};

type SelectedMedia = { file: File; previewUrl: string };
const maxImageBytes = Number(import.meta.env.VITE_ITEM_IMAGE_MAX_BYTES || 10 * 1024 * 1024);
const maxVideoBytes = Number(import.meta.env.VITE_ITEM_VIDEO_MAX_BYTES || 25 * 1024 * 1024);

export const ReportItemPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const initialType: ItemStatus = searchParams.get('type') === 'found' ? 'Found' : 'Lost';
  const defaultContact = user?.email.includes('@') ? user.email : '';
  const [type, setType] = useState<ItemStatus>(initialType);
  const [title, setTitle] = useState('');
  const [categories, setCategories] = useState(['Other']);
  const [category, setCategory] = useState('Other');
  const [description, setDescription] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState('');
  const [contact, setContact] = useState(defaultContact);
  const [custodyLocation, setCustodyLocation] = useState('');
  const [photos, setPhotos] = useState<SelectedMedia[]>([]);
  const [videos, setVideos] = useState<SelectedMedia[]>([]);
  const selectedMediaRef = useRef<SelectedMedia[]>([]);
  const [existingMedia, setExistingMedia] = useState<ReportMedia[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const editId = searchParams.get('edit');
    if (!editId) return;
    let active = true;
    apiRequest<Array<{
      id: string;
      title: string;
      type: 'Lost' | 'Found';
      category: string;
      description: string;
      privateDetails: string;
      location: string;
      occurredAt: string;
      contactEmail: string | null;
      custodyLocation: string | null;
      reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
      media: ReportMedia[];
    }>>('/items/mine')
      .then((reports) => {
        const report = reports.find((entry) => entry.id === editId);
        if (!active || !report) return;
        if (report.reviewStatus !== 'PENDING') {
          setError('Only reports awaiting review can be edited.');
          return;
        }
        setType(report.type);
        setTitle(report.title);
        setCategory(report.category);
        setDescription(report.description);
        setPrivateDetails(report.privateDetails);
        setLocation(report.location);
        setDate(report.occurredAt.slice(0, 10));
        setContact(report.contactEmail ?? '');
        setCustodyLocation(report.custodyLocation ?? '');
        setExistingMedia(report.media);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'The report could not be loaded.'));
    return () => { active = false; };
  }, [searchParams]);

  useEffect(() => {
    selectedMediaRef.current = [...photos, ...videos];
  }, [photos, videos]);

  useEffect(() => () => {
    selectedMediaRef.current.forEach((entry) => URL.revokeObjectURL(entry.previewUrl));
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest<string[]>('/items/categories')
      .then((records) => {
        if (!active) return;
        setCategories(records.length > 0 ? records : ['Other']);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const changeType = (nextType: ItemStatus) => {
    setType(nextType);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('type', nextType.toLowerCase());
      return next;
    });
    setSuccess(false);
  };

  const removeSelectedMedia = (mediaType: 'IMAGE' | 'VIDEO', entry: SelectedMedia) => {
    URL.revokeObjectURL(entry.previewUrl);
    if (mediaType === 'IMAGE') setPhotos((current) => current.filter((file) => file !== entry));
    else setVideos((current) => current.filter((file) => file !== entry));
  };

  const addMediaFiles = (mediaType: 'IMAGE' | 'VIDEO', files: FileList | null) => {
    setError('');
    const selected = Array.from(files ?? []);
    if (existingMedia.length + photos.length + videos.length + selected.length > 4) {
      setError('A report can have up to four images and videos combined.');
      return;
    }
    const maxBytes = mediaType === 'IMAGE' ? maxImageBytes : maxVideoBytes;
    const allowedMimeTypes = mediaType === 'IMAGE'
      ? ['image/jpeg', 'image/png', 'image/webp']
      : ['video/mp4', 'video/webm'];
    const invalid = selected.find((file) => !allowedMimeTypes.includes(file.type) || file.size > maxBytes);
    if (invalid) {
      setError(mediaType === 'IMAGE'
        ? `Choose JPG, PNG, or WebP images no larger than ${Math.round(maxBytes / (1024 * 1024))} MB each.`
        : `Choose MP4 or WebM videos no larger than ${Math.round(maxBytes / (1024 * 1024))} MB each.`);
      return;
    }
    const additions = selected.map((file) => ({ file, previewUrl: URL.createObjectURL(file) }));
    if (mediaType === 'IMAGE') setPhotos((current) => [...current, ...additions]);
    else setVideos((current) => [...current, ...additions]);
  };

  const submitReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const editId = searchParams.get('edit');
      const body = new FormData();
      body.append('type', type);
      body.append('title', title.trim());
      body.append('category', category);
      body.append('location', location.trim());
      body.append('occurredAt', date);
      body.append('description', description.trim());
      body.append('privateDetails', privateDetails.trim());
      body.append('contactEmail', contact.trim());
      if (type === 'Found') body.append('custodyLocation', custodyLocation.trim());
      if (editId) body.append('retainedMediaIds', JSON.stringify(existingMedia.map((entry) => entry.id)));
      [...photos, ...videos].forEach(({ file }) => body.append('media', file, file.name));
      await apiRequest(editId ? `/items/${editId}` : '/items', {
        method: editId ? 'PATCH' : 'POST',
        body,
      });
      setSuccess(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The report could not be saved.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="community-page">
      <PublicHeader />
      <section className="community-banner">
        <div><Link to="/items">← Back to lost &amp; found</Link><h1>{type === 'Lost' ? 'Let’s help bring it home.' : 'Thank you for looking out.'}</h1><p>Tell your neighbors what you {type.toLowerCase()} and where it happened.</p></div>
      </section>
      <main className="report-layout">
        {success ? (
          <section className="report-success" role="status">
            <span aria-hidden="true">✓</span><h2>Your {type.toLowerCase()} item report is {searchParams.get('edit') ? 'updated' : 'saved'}.</h2>
            <p>Your report is saved and waiting for administrator approval. It will appear in public listings after approval.</p>
            <Link className="community-button" to="/my-reports">Track or delete your pending report</Link>
          </section>
        ) : (
          <>
            <form className="report-form" onSubmit={(event) => void submitReport(event)}>
              <div className="report-form__heading"><div><h2>Report an item</h2><p>Fields marked with * are required.</p></div><span>QCU LOST &amp; FOUND</span></div>
              <div className="report-type-switch" role="group" aria-label="Report type">
                {(['Lost', 'Found'] as const).map((option) => <button key={option} type="button" className={type === option ? 'report-type-switch__active' : ''} aria-pressed={type === option} onClick={() => changeType(option)}>I {option.toLowerCase()} something</button>)}
              </div>
              <fieldset>
                <legend>1. About your item</legend>
                <p className="report-help">Share enough detail to help identify the item. Keep one or two distinctive details private.</p>
                <label>Item name *<input required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Olive green backpack" /></label>
                <div className="report-form__row">
                  <label>Category *<select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((option) => <option key={option}>{option}</option>)}</select></label>
                  <label>Date {type === 'Lost' ? 'lost' : 'found'} *<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
                </div>
                <label>Public description *<textarea required minLength={8} maxLength={600} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Color, general appearance, and other non-sensitive details." /></label>
                <label>Private identifying details{type === 'Found' ? ' *' : ' (optional)'}<textarea required={type === 'Found'} minLength={type === 'Found' ? 5 : undefined} maxLength={1000} value={privateDetails} onChange={(event) => setPrivateDetails(event.target.value)} placeholder="A unique mark, contents, brand/model, or accessory. Never shown on the public listing." /></label>
              </fieldset>
              <fieldset>
                <legend>2. When and where</legend>
                <label>Approximate campus location *<input required maxLength={120} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Building, floor, or nearby landmark" /></label>
                {type === 'Found' && <label>Current custody or storage location *<input required maxLength={120} value={custodyLocation} onChange={(event) => setCustodyLocation(event.target.value)} placeholder="e.g. Handed in at the campus security office" /></label>}
              </fieldset>
              <fieldset>
                <legend>3. How neighbors can reach you</legend>
                <label>Contact email<input type="email" maxLength={254} value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Your campus email (optional)" /></label>
                <p className="report-help">Your contact email is stored privately and is not shown on the public listing.</p>
              </fieldset>
              {error && <p className="community-error" role="alert">{error}</p>}
              <div className="report-form__actions"><button type="submit" className="community-button" disabled={isSubmitting}>{isSubmitting ? 'Saving report…' : `Post ${type.toLowerCase()} item →`}</button></div>
            </form>

            <aside className="report-aside">
              <section className="report-photo">
                <h2>Add a photo</h2><p>Optional. A clear photo can help make all the difference.</p>
                {existingMedia.filter((entry) => entry.type === 'IMAGE').map((entry) => (
                  <div className="report-photo__existing" key={entry.id}>
                    <img className="report-photo__preview" src={resolveApiUrl(entry.url)} alt={entry.fileName || 'Existing report photo'} />
                    <button type="button" className="report-photo__remove" onClick={() => setExistingMedia((current) => current.filter((media) => media.id !== entry.id))}>
                      Remove {entry.fileName || 'existing photo'}
                    </button>
                  </div>
                ))}
                {photos.map((entry) => <div className="report-photo__existing" key={entry.previewUrl}><img className="report-photo__preview" src={entry.previewUrl} alt={entry.file.name} /><button type="button" className="report-photo__remove" onClick={() => removeSelectedMedia('IMAGE', entry)}>Remove {entry.file.name}</button></div>)}
                {!photos.length && !existingMedia.some((entry) => entry.type === 'IMAGE') && <div className="report-photo__empty" aria-hidden="true">⌑</div>}
                <label className="community-button community-button--secondary report-photo__picker">＋ Add photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { addMediaFiles('IMAGE', event.currentTarget.files); event.currentTarget.value = ''; }} /></label>
                <small>JPG, PNG, or WebP · Up to {Math.round(maxImageBytes / (1024 * 1024))} MB each</small>
              </section>
              <section className="report-photo">
                <h2>Add videos</h2><p>Optional. Add short MP4 or WebM clips.</p>
                {existingMedia.filter((entry) => entry.type === 'VIDEO').map((entry) => (
                  <div className="report-photo__existing" key={entry.id}>
                    <video className="report-photo__preview" src={resolveApiUrl(entry.url)} controls />
                    <button type="button" className="report-photo__remove" onClick={() => setExistingMedia((current) => current.filter((media) => media.id !== entry.id))}>
                      Remove {entry.fileName || 'existing video'}
                    </button>
                  </div>
                ))}
                {videos.map((entry) => <div className="report-photo__existing" key={entry.previewUrl}><video className="report-photo__preview" src={entry.previewUrl} controls /><button type="button" className="report-photo__remove" onClick={() => removeSelectedMedia('VIDEO', entry)}>Remove {entry.file.name}</button></div>)}
                {!videos.length && !existingMedia.some((entry) => entry.type === 'VIDEO') && <div className="report-photo__empty" aria-hidden="true">▶</div>}
                <label className="community-button community-button--secondary report-photo__picker">＋ Add videos<input type="file" accept="video/mp4,video/webm" multiple onChange={(event) => { addMediaFiles('VIDEO', event.currentTarget.files); event.currentTarget.value = ''; }} /></label>
                <small>MP4 or WebM · Up to {Math.round(maxVideoBytes / (1024 * 1024))} MB each</small>
              </section>
              <section className="report-guidance"><h2>A good report goes a long way.</h2><strong>Be specific</strong><p>Mention the color, brand, and any visible features.</p><strong>Keep a detail just for you</strong><p>Save a unique mark or the contents to help prove ownership.</p><strong>Stay safe</strong><p>Meet in a public place and never send money to recover an item.</p></section>
              <section className="report-guidance report-guidance--plain"><h2>What happens next?</h2><p>An administrator reviews your report before it appears in the lost &amp; found listings. Private identifying details and contact information are never shown publicly.</p></section>
            </aside>
          </>
        )}
      </main>
      <PublicFooter />
    </div>
  );
};

type CommunityThread = {
  id: string;
  title: string;
  excerpt: string;
  authorId: string;
  author: string;
  createdAt: string;
  replies: Array<{ id: string; author: string; content: string; createdAt: string }>;
  replyCount: number;
  followerCount: number;
};

const formatThreadTime = (date: string): string => new Date(date).toLocaleString();

export const ThreadsPage = () => {
  const { user } = useAuth();
  const [threads, setThreads] = useState<CommunityThread[]>([]);
  const [following, setFollowing] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'All threads' | 'Following' | 'My threads'>('All threads');
  const [query, setQuery] = useState('');
  const [isStarting, setIsStarting] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [isSubmittingReply, setIsSubmittingReply] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const selectedThread = threads.find((thread) => thread.id === selectedThreadId) ?? null;
  const repliesListRef = useRef<HTMLDivElement | null>(null);

  const loadThreads = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [records, follows] = await Promise.all([
        apiRequest<CommunityThread[]>('/threads'),
        user ? apiRequest<string[]>('/threads/following') : Promise.resolve([]),
      ]);
      setThreads(records);
      setFollowing(follows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Community threads could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (!selectedThreadId) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedThreadId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedThreadId]);

  useEffect(() => {
    if (selectedThreadId && repliesListRef.current) {
      repliesListRef.current.scrollTo({
        top: repliesListRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [selectedThread?.replies.length, selectedThreadId]);

  const visibleThreads = useMemo(() => {
    const search = query.trim().toLowerCase();
    return threads.filter((thread) => {
      const matchesFilter = filter === 'All threads'
        || (filter === 'Following' ? following.includes(thread.id) : thread.authorId === user?.id);
      return matchesFilter && `${thread.title} ${thread.excerpt}`.toLowerCase().includes(search);
    });
  }, [filter, following, query, threads, user?.id]);

  const toggleFollow = async (id: string) => {
    const isFollowing = following.includes(id);
    setError('');
    try {
      await apiRequest<void>(`/threads/${id}/follow`, { method: isFollowing ? 'DELETE' : 'POST' });
      setFollowing(isFollowing ? following.filter((threadId) => threadId !== id) : [...following, id]);
      setThreads((current) => current.map((thread) => thread.id === id
        ? { ...thread, followerCount: thread.followerCount + (isFollowing ? -1 : 1) }
        : thread));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The follow status could not be updated.');
    }
  };

  const addReply = async (event: FormEvent<HTMLFormElement>, thread: CommunityThread) => {
    event.preventDefault();
    const text = replyDrafts[thread.id]?.trim();
    if (!text || isSubmittingReply) return;
    setError('');
    setStatus('');
    setIsSubmittingReply(true);
    try {
      await apiRequest(`/threads/${thread.id}/replies`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
      setReplyDrafts((current) => ({ ...current, [thread.id]: '' }));
      setStatus('Reply posted.');
      await loadThreads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reply could not be posted.');
    } finally {
      setIsSubmittingReply(false);
    }
  };

  const startThread = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    try {
      await apiRequest('/threads', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle.trim(), body: newBody.trim() }),
      });
      setNewTitle('');
      setNewBody('');
      setIsStarting(false);
      setStatus('Your thread is now visible to the community.');
      await loadThreads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The thread could not be posted.');
    }
  };

  const deleteThread = async (thread: CommunityThread) => {
    if (!window.confirm(`Delete "${thread.title}" and its replies? This cannot be undone.`)) return;
    setDeletingThreadId(thread.id);
    setError('');
    setStatus('');
    try {
      await apiRequest<void>(`/threads/${thread.id}`, { method: 'DELETE' });
      setThreads((current) => current.filter((entry) => entry.id !== thread.id));
      setFollowing((current) => current.filter((id) => id !== thread.id));
      setStatus('Thread deleted.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The thread could not be deleted.');
    } finally {
      setDeletingThreadId(null);
    }
  };

  return (
    <div className="community-page">
      <PublicHeader />
      <section className="community-banner community-banner--threads"><div><p className="community-eyebrow">YOUR NEIGHBORHOOD, CONNECTED</p><h1>Community threads</h1><p>A sighting, a question, a happy reunion. Every little update helps.</p></div>{user ? <button type="button" className="community-button" onClick={() => setIsStarting(!isStarting)}>{isStarting ? 'Cancel' : '+ Start a thread'}</button> : <Link className="community-button" to="/login" state={{ from: '/threads' }}>Log in to start a thread</Link>}</section>
      <main className="threads-layout">
        <section className="threads-main">
          <div className="thread-controls">
            <label className="thread-search"><span aria-hidden="true">⌕</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search threads, items or neighborhoods" /></label>
            <div className="thread-filters">{(['All threads', 'Following', 'My threads'] as const).map((option) => <button key={option} type="button" className={filter === option ? 'thread-filter--active' : ''} onClick={() => setFilter(option)} disabled={option !== 'All threads' && !user}>{option}</button>)}</div>
            <span className="thread-location">QCU campus community</span>
          </div>
          {status && !selectedThread && <p className="thread-status" role="status">{status}</p>}
          {error && !selectedThread && <p className="community-error" role="alert">{error}</p>}
          {isStarting && <form className="thread-compose" onSubmit={(event) => void startThread(event)}><h2>Start a community thread</h2><label>Thread title<input required maxLength={100} value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="What would you like neighbors to know?" /></label><label>Message<textarea required minLength={4} maxLength={1000} value={newBody} onChange={(event) => setNewBody(event.target.value)} onKeyDown={submitOnEnter} placeholder="Keep personal and identifying details private." /></label><button className="community-button" type="submit">Post thread</button></form>}
          {isLoading ? <div className="browse-empty" role="status">Loading community threads…</div> : visibleThreads.length ? visibleThreads.map((thread) => (
            <article className="thread-card" key={thread.id}>
              <div className="thread-card__content">
                <div className="thread-card__meta"><span>COMMUNITY</span><span>{thread.author} · {formatThreadTime(thread.createdAt)}</span></div>
                <h2>{thread.title}</h2><p>{thread.excerpt}</p>
                <div className="thread-card__actions">
                <button
                  type="button"
                  className="thread-comments-trigger"
                  aria-label={`View replies for ${thread.title}: ${thread.replyCount}`}
                  onClick={() => {
                    setError('');
                    setStatus('');
                    setSelectedThreadId(thread.id);
                  }}
                >
                  View replies ({thread.replyCount})
                </button>
                <span>{thread.followerCount} following</span>
                  {user ? <button type="button" onClick={() => void toggleFollow(thread.id)}>{following.includes(thread.id) ? 'Following ✓' : 'Follow thread'}</button> : <Link to="/login" state={{ from: '/threads' }}>Log in to follow</Link>}
                  {user && (user.id === thread.authorId || user.role === 'admin' || user.role === 'super_admin') && (
                    <button
                      type="button"
                      className="thread-delete-button"
                      aria-label={`Delete thread: ${thread.title}`}
                      disabled={deletingThreadId === thread.id}
                      onClick={() => void deleteThread(thread)}
                    >
                      {deletingThreadId === thread.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          )) : <div className="browse-empty"><h3>No threads here yet</h3><p>Try a different filter, or start a conversation with your neighbors.</p>{user ? <button type="button" onClick={() => setIsStarting(true)}>Start a thread</button> : <Link to="/login" state={{ from: '/threads' }}>Log in to start a thread</Link>}</div>}
        </section>
        <aside className="threads-aside">
          <section><h2>Small updates. Big help.</h2><p>Share a sighting or ask your neighbors. Keep the conversation kind, local and useful.</p><Link className="community-button" to="/report-item?type=lost">Report a lost item ↗</Link></section>
          <section><h2>QCU community</h2><strong>{threads.length} active {threads.length === 1 ? 'thread' : 'threads'}</strong><p>Conversations posted by members of the campus community.</p></section>
          <section><h2>A friendly reminder</h2><p>Keep phone numbers, addresses and identifying details out of public posts. Use a private message to arrange a safe reunion.</p><Link to="/safety-help">Read our safety tips ↗</Link></section>
        </aside>
      </main>
      {selectedThread && (
        <div
          className="thread-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedThreadId(null);
          }}
        >
          <section
            className="thread-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`thread-dialog-title-${selectedThread.id}`}
          >
            <header className="thread-dialog__header">
              <div>
                <span>COMMUNITY THREAD</span>
                <h2 id={`thread-dialog-title-${selectedThread.id}`}>{selectedThread.title}</h2>
                <p>{selectedThread.author} · {formatThreadTime(selectedThread.createdAt)}</p>
              </div>
              <button type="button" onClick={() => setSelectedThreadId(null)} aria-label="Close replies">×</button>
            </header>
            <div className="thread-dialog__replies" ref={repliesListRef} aria-label="Thread replies">
              {selectedThread.replies.length
                ? selectedThread.replies.map((reply) => (
                  <article className="thread-dialog__reply" key={reply.id}>
                    <div><strong>{reply.author}</strong><time>{formatThreadTime(reply.createdAt)}</time></div>
                    <p>{reply.content}</p>
                  </article>
                ))
                : <p className="thread-dialog__empty">No replies yet. Start the conversation.</p>}
            </div>
            <div className="thread-dialog__compose">
              {status && <p className="thread-status" role="status">{status}</p>}
              {error && <p className="community-error" role="alert">{error}</p>}
              {user
                ? <form onSubmit={(event) => void addReply(event, selectedThread)}>
                  <textarea
                    aria-label={`Write a reply to ${selectedThread.title}`}
                    maxLength={500}
                    value={replyDrafts[selectedThread.id] ?? ''}
                    onChange={(event) => setReplyDrafts((current) => ({ ...current, [selectedThread.id]: event.target.value }))}
                    onKeyDown={submitOnEnter}
                    placeholder="Write a comment..."
                    autoFocus
                  />
                  <button className="community-button" type="submit" disabled={isSubmittingReply || !replyDrafts[selectedThread.id]?.trim()}>
                    {isSubmittingReply ? 'Posting…' : 'Post reply'}
                  </button>
                </form>
                : <p><Link to="/login" state={{ from: '/threads' }}>Log in</Link> to join the conversation.</p>}
            </div>
          </section>
        </div>
      )}
      <PublicFooter />
    </div>
  );
};

type MyClaimsResponse = {
  claims: Array<{
    id: string;
    itemId: string;
    itemTitle: string;
    status: 'PENDING' | 'VERIFIED' | 'REJECTED';
    submittedAt: string;
    documents: Array<{
      id: string;
      documentType: 'COR' | 'CLASS_SCHEDULE';
      fileName: string;
      url: string;
    }>;
  }>;
  foundLostItems: Array<{
    id: string;
    title: string;
    status: 'FOUND' | 'RETURNED';
    foundItemTitle: string | null;
    resolutionLocation: string | null;
    updatedAt: string;
  }>;
};

export const MyClaimsPage = () => {
  const [history, setHistory] = useState<MyClaimsResponse>({ claims: [], foundLostItems: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest<MyClaimsResponse>('/claims/mine')
      .then((records) => {
        if (active) setHistory(records);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Your claims could not be loaded.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="community-page">
      <PublicHeader />
      <section className="community-banner"><div><p className="community-eyebrow">YOUR ACCOUNT</p><h1>My claims</h1><p>Track ownership claims you’ve submitted.</p></div></section>
      <main className="claims-list">
        {isLoading
          ? <p role="status">Loading your claims…</p>
          : error
            ? <p className="community-error" role="alert">{error}</p>
            : <>
              <section className="claims-history-section">
                <h2>Items you successfully claimed</h2>
                {history.claims.some((claim) => claim.status === 'VERIFIED')
                  ? history.claims.filter((claim) => claim.status === 'VERIFIED').map((claim) => (
                    <article className="claim-card" key={claim.id}>
                      <div><span className="claim-status">Ownership approved</span><h3>{claim.itemTitle}</h3><p>Approved {new Date(claim.submittedAt).toLocaleDateString()}</p></div>
                      <p>Your ownership claim was approved. Contact the poster or campus office to arrange collection.</p>
                    </article>
                  ))
                  : <p>No approved ownership claims yet.</p>}
              </section>
              <section className="claims-history-section">
                <h2>Your lost items found</h2>
                {history.foundLostItems.length
                  ? history.foundLostItems.map((item) => (
                    <article className="claim-card" key={item.id}>
                      <div><span className="claim-status">{item.status === 'RETURNED' ? 'Returned to you' : 'Found — ready to claim'}</span><h3>{item.title}</h3><p>Updated {new Date(item.updatedAt).toLocaleDateString()}</p></div>
                      <p>{item.foundItemTitle ? `Matched found-item report: ${item.foundItemTitle}. ` : ''}{item.resolutionLocation ? `Collection location: ${item.resolutionLocation}.` : 'Please contact campus staff to arrange collection.'}</p>
                    </article>
                  ))
                  : <p>Lost reports confirmed as found will appear here.</p>}
              </section>
              <section className="claims-history-section">
                <h2>Other claim requests</h2>
                {history.claims.filter((claim) => claim.status !== 'VERIFIED').length
                  ? history.claims.filter((claim) => claim.status !== 'VERIFIED').map((claim) => (
                    <article className="claim-card" key={claim.id}>
                      <div><span className="claim-status">{claim.status === 'REJECTED' ? 'Rejected' : 'Pending review'}</span><h3>{claim.itemTitle}</h3><p>Submitted {new Date(claim.submittedAt).toLocaleDateString()}</p></div>
                      <p>{claim.status === 'PENDING' ? 'An administrator is reviewing your claim.' : 'Your claim was not approved. Contact campus support if you need more information.'}</p>
                      {claim.documents.map((document) => (
                        <a className="claim-document-link" href={resolveApiUrl(document.url)} key={document.id}>
                          {document.documentType === 'COR' ? 'Certificate of Registration' : 'Class schedule'} · {document.fileName}
                        </a>
                      ))}
                    </article>
                  ))
                  : <p>No other claim requests.</p>}
              </section>
              {!history.claims.length && !history.foundLostItems.length && <div className="browse-empty"><h2>No claims or found lost items yet</h2><p>Your ownership claims and lost reports confirmed as found will appear here.</p><Link className="community-button" to="/items">Browse items</Link></div>}
            </>}
      </main>
      <PublicFooter />
    </div>
  );
};
