import './App.css'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

type Role = 'user' | 'admin'
type ReviewStatus = 'pending' | 'passed' | 'modified' | 'deleted'
type WorkspacePage = 'review' | 'timestamp'
type AnnotationKind = 'footwork'

type LoginResponse = {
  access_token: string
  token_type: 'bearer'
  role: Role
  name: string
}

type RegisterResponse = {
  id: string
  name: string
  role: Role
}

type MeResponse = {
  id: string
  name: string
  role: Role
}

type ReviewItem = {
  id: string
  item_key: string
  video_id: string
  video_path: string
  video_uri: string
  type: string
  dimension: string
  q_category: string
  question: string
  options: string[]
  answer: string
  status: ReviewStatus
  is_delete: boolean
  is_modified: boolean
  _modifiedAt: string | null
  _modified_by: string | null
}

type ReviewItemsResponse = {
  items: ReviewItem[]
}

type VideoMarker = {
  timestamp_seconds: number
  note: string
}

type VideoAnnotationItem = {
  kind: AnnotationKind
  video_group: string
  video_name: string
  video_path: string
  video_uri: string
  is_completed: boolean
  completed_by: string | null
  completed_at: string | null
  markers: VideoMarker[]
}

type VideoAnnotationItemsResponse = {
  items: VideoAnnotationItem[]
}

type VideoAnnotationSaveResponse = {
  item: VideoAnnotationItem
}

type SaveAnnotationOptions = {
  isCompleted: boolean
  advance?: boolean
}

function getTaskLabel(item: Pick<ReviewItem, 'dimension' | 'q_category'>): string {
  return `${item.dimension}_${item.q_category}`
}

const STATUS_TEXT: Record<ReviewStatus, string> = {
  pending: '待审核',
  passed: '已通过',
  modified: '已修改',
  deleted: '已删除',
}

const NAV_PAGE_SIZE = 20

const ANNOTATION_KIND_TEXT: Record<AnnotationKind, string> = {
  footwork: '步法标记',
}

const ANNOTATION_KIND_HINT: Record<AnnotationKind, string> = {
  footwork: 'stsq 与 Chsq 文件夹视频；记录时间戳和步法类型。',
}

const FOOTWORK_OTHER_VALUE = 'Other 其他'

const FOOTWORK_OPTIONS = [
  'Twizzle 捻转步',
  'Bracket 括弧步',
  'Rocker 摇滚步',
  'Counter 外勾步/逆转步',
  'Loop 结环步',
  'Choctaw 乔克塔步',
  'Three Turn 三转',
  'Mohawk 莫霍克步',
  'Change of Edge 变刃',
  'Cross Roll / Cross Step 交叉滚动/交叉步',
  'Chasse 沙塞步',
  'Progressive 追步',
  'Toe Step 点冰步',
  'Spiral / Arabesque 燕式/阿拉贝斯克',
  'Spread Eagle 大一字',
  'Ina Bauer 鲍步',
  'Hydroblading 水滑',
  'Lunge / Knee Slide 弓步/膝滑',
  'Choreographic Jump 编排跳',
  'Choreographic Spin 编排旋转',
  FOOTWORK_OTHER_VALUE,
]

function formatTimestamp(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const minutes = Math.floor(safeSeconds / 60)
  const remainingSeconds = safeSeconds - minutes * 60
  return `${String(minutes).padStart(2, '0')}:${remainingSeconds.toFixed(3).padStart(6, '0')}`
}

function formatBeijingTime(value: string | null): string {
  if (!value) return '--'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value

  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

  return formatter.format(date).replace(/\//g, '-')
}

async function apiJson<T>(
  path: string,
  init?: RequestInit & { token?: string; json?: unknown },
): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set('Accept', 'application/json')
  if (init?.json !== undefined) headers.set('Content-Type', 'application/json')
  if (init?.token) headers.set('Authorization', `Bearer ${init.token}`)

  const res = await fetch(path, {
    ...init,
    headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  })

  if (!res.ok) {
    const text = await res.text()
    try {
      const parsed = JSON.parse(text) as { detail?: string }
      throw new Error(parsed.detail || text || `HTTP ${res.status}`)
    } catch {
      throw new Error(text || `HTTP ${res.status}`)
    }
  }

  return (await res.json()) as T
}

function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem('token') ?? '')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authError, setAuthError] = useState('')
  const [authSuccess, setAuthSuccess] = useState('')
  const [pageError, setPageError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [registerName, setRegisterName] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('')

  const [items, setItems] = useState<ReviewItem[]>([])
  const [selectedTask, setSelectedTask] = useState('ALL')
  const [selectedType, setSelectedType] = useState('ALL')
  const [currentIndex, setCurrentIndex] = useState(0)
  const [navigatorPage, setNavigatorPage] = useState(0)
  const [isNavigatorExpanded, setIsNavigatorExpanded] = useState(false)
  const [isEditingAnswer, setIsEditingAnswer] = useState(false)
  const [draftAnswer, setDraftAnswer] = useState('')
  const [busyAction, setBusyAction] = useState<'pass' | 'delete' | 'modify' | ''>('')

  const [activePage, setActivePage] = useState<WorkspacePage>('review')
  const annotationKind: AnnotationKind = 'footwork'
  const [annotationItems, setAnnotationItems] = useState<VideoAnnotationItem[]>([])
  const [annotationIndex, setAnnotationIndex] = useState(0)
  const [annotationMarkers, setAnnotationMarkers] = useState<VideoMarker[]>([])
  const [selectedFootworkOption, setSelectedFootworkOption] = useState(FOOTWORK_OPTIONS[0])
  const [customFootworkNote, setCustomFootworkNote] = useState('')
  const [annotationLoading, setAnnotationLoading] = useState(false)
  const [annotationSaving, setAnnotationSaving] = useState(false)

  const panelScrollRef = useRef<HTMLDivElement | null>(null)
  const annotationVideoRef = useRef<HTMLVideoElement | null>(null)

  const taskOptions = useMemo(() => ['ALL', ...Array.from(new Set(items.map((item) => getTaskLabel(item))))], [items])
  const typeOptions = useMemo(() => ['ALL', ...Array.from(new Set(items.map((item) => item.type)))], [items])

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        const matchTask = selectedTask === 'ALL' || getTaskLabel(item) === selectedTask
        const matchType = selectedType === 'ALL' || item.type === selectedType
        return matchTask && matchType
      }),
    [items, selectedTask, selectedType],
  )

  const currentItem = filteredItems[currentIndex] ?? null
  const navigatorPageCount = Math.max(1, Math.ceil(filteredItems.length / NAV_PAGE_SIZE))
  const currentNavigatorPageItems = useMemo(() => {
    const start = navigatorPage * NAV_PAGE_SIZE
    return filteredItems.slice(start, start + NAV_PAGE_SIZE).map((item, offset) => ({
      item,
      index: start + offset,
    }))
  }, [filteredItems, navigatorPage])
  const navigatorItems = isNavigatorExpanded
    ? filteredItems.map((item, index) => ({ item, index }))
    : currentNavigatorPageItems
  const passedCount = items.filter((item) => item.status === 'passed').length
  const deletedCount = items.filter((item) => item.status === 'deleted').length
  const modifiedCount = items.filter((item) => item.status === 'modified').length
  const currentAnnotationItem = annotationItems[annotationIndex] ?? null
  const annotationCompletedCount = annotationItems.filter((item) => item.is_completed).length
  const annotationPendingCount = annotationItems.length - annotationCompletedCount

  const loadReviewItems = useCallback(async () => {
    if (!token) return
    setPageError('')
    const response = await apiJson<ReviewItemsResponse>('/api/v1/review-items', { token })
    setItems(response.items)
  }, [token])

  const loadAnnotationItems = useCallback(async () => {
    if (!token) return
    setAnnotationLoading(true)
    setPageError('')
    try {
      const response = await apiJson<VideoAnnotationItemsResponse>(`/api/v1/video-annotations?kind=${annotationKind}`, {
        token,
      })
      setAnnotationItems(response.items)
    } finally {
      setAnnotationLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (!token) {
      setMe(null)
      setItems([])
      setAnnotationItems([])
      return
    }

    apiJson<MeResponse>('/api/v1/auth/me', { token })
      .then(setMe)
      .catch(() => {
        setToken('')
        localStorage.removeItem('token')
        setMe(null)
      })
  }, [token])

  useEffect(() => {
    if (!token) return
    loadReviewItems().catch((error) => {
      setPageError(error instanceof Error ? error.message : '加载审核数据失败')
    })
  }, [loadReviewItems, token])

  useEffect(() => {
    if (!token || activePage !== 'timestamp') return
    loadAnnotationItems().catch((error) => {
      setPageError(error instanceof Error ? error.message : '加载标注视频失败')
    })
  }, [activePage, loadAnnotationItems, token])

  useEffect(() => {
    setCurrentIndex(0)
  }, [selectedTask, selectedType])

  useEffect(() => {
    if (currentIndex >= filteredItems.length) {
      setCurrentIndex(filteredItems.length > 0 ? filteredItems.length - 1 : 0)
    }
  }, [filteredItems.length, currentIndex])

  useEffect(() => {
    const pageForCurrentIndex = Math.floor(currentIndex / NAV_PAGE_SIZE)
    setNavigatorPage(Math.min(pageForCurrentIndex, navigatorPageCount - 1))
  }, [currentIndex, navigatorPageCount])

  useEffect(() => {
    panelScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    setIsEditingAnswer(false)
    setDraftAnswer(currentItem?.answer ?? '')
  }, [currentIndex, currentItem?.answer, currentItem?.id])

  useEffect(() => {
    setAnnotationIndex(0)
    setAnnotationMarkers([])
    setSelectedFootworkOption(FOOTWORK_OPTIONS[0])
    setCustomFootworkNote('')
  }, [annotationKind])

  useEffect(() => {
    if (annotationIndex >= annotationItems.length) {
      setAnnotationIndex(annotationItems.length > 0 ? annotationItems.length - 1 : 0)
    }
  }, [annotationItems.length, annotationIndex])

  useEffect(() => {
    setAnnotationMarkers(currentAnnotationItem?.markers ?? [])
    setSelectedFootworkOption(FOOTWORK_OPTIONS[0])
    setCustomFootworkNote('')
  }, [currentAnnotationItem?.video_path, currentAnnotationItem?.kind, currentAnnotationItem?.markers])

  async function handleLogin() {
    setAuthError('')
    setAuthSuccess('')
    setAuthLoading(true)
    try {
      const res = await apiJson<LoginResponse>('/api/v1/auth/login', {
        method: 'POST',
        json: { name, password },
      })
      setToken(res.access_token)
      localStorage.setItem('token', res.access_token)
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : '登录失败')
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleRegister() {
    setAuthError('')
    setAuthSuccess('')
    setAuthLoading(true)
    if (registerPassword !== registerConfirmPassword) {
      setAuthError('两次输入的密码不一致')
      setAuthLoading(false)
      return
    }
    try {
      await apiJson<RegisterResponse>('/api/v1/auth/register', {
        method: 'POST',
        json: { name: registerName, password: registerPassword },
      })
      setAuthMode('login')
      setName(registerName.trim())
      setPassword('')
      setRegisterName('')
      setRegisterPassword('')
      setRegisterConfirmPassword('')
      setAuthSuccess('注册成功，请登录')
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : '注册失败')
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (authLoading) return
    if (authMode === 'login') {
      await handleLogin()
    } else {
      await handleRegister()
    }
  }

  function logout() {
    setToken('')
    localStorage.removeItem('token')
    setMe(null)
    setItems([])
    setSelectedTask('ALL')
    setSelectedType('ALL')
    setCurrentIndex(0)
    setIsEditingAnswer(false)
    setDraftAnswer('')
    setActivePage('review')
    setAnnotationItems([])
    setAnnotationIndex(0)
    setAnnotationMarkers([])
    setSelectedFootworkOption(FOOTWORK_OPTIONS[0])
    setCustomFootworkNote('')
  }

  function replaceItem(updatedItem: ReviewItem) {
    setItems((prev) => prev.map((item) => (item.id === updatedItem.id ? updatedItem : item)))
  }

  function advanceToNextItem() {
    setCurrentIndex((prev) => (filteredItems.length > 0 ? Math.min(prev + 1, filteredItems.length - 1) : 0))
  }

  async function handlePass() {
    if (!token || !currentItem) return
    setBusyAction('pass')
    setPageError('')
    try {
      const updated = await apiJson<ReviewItem>(`/api/v1/review-items/${currentItem.id}/pass`, {
        method: 'POST',
        token,
      })
      replaceItem(updated)
      advanceToNextItem()
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '通过操作失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleDelete() {
    if (!token || !currentItem) return
    setBusyAction('delete')
    setPageError('')
    try {
      const updated = await apiJson<ReviewItem>(`/api/v1/review-items/${currentItem.id}/delete`, {
        method: 'POST',
        token,
      })
      replaceItem(updated)
      advanceToNextItem()
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '删除操作失败')
    } finally {
      setBusyAction('')
    }
  }

  async function handleModify() {
    if (!token || !currentItem) return
    const trimmed = draftAnswer.trim()
    if (!trimmed || trimmed === currentItem.answer.trim()) return

    setBusyAction('modify')
    setPageError('')
    try {
      const updated = await apiJson<ReviewItem>(`/api/v1/review-items/${currentItem.id}/modify`, {
        method: 'POST',
        token,
        json: { answer: trimmed },
      })
      replaceItem(updated)
      setIsEditingAnswer(false)
      setDraftAnswer(updated.answer)
      advanceToNextItem()
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '修改保存失败')
    } finally {
      setBusyAction('')
    }
  }

  function replaceAnnotationItem(updatedItem: VideoAnnotationItem) {
    setAnnotationItems((prev) => prev.map((item) => (item.video_path === updatedItem.video_path ? updatedItem : item)))
  }

  function updateCurrentAnnotationItem(markers: VideoMarker[], isCompleted?: boolean) {
    if (!currentAnnotationItem) return
    setAnnotationItems((prev) =>
      prev.map((item) =>
        item.video_path === currentAnnotationItem.video_path
          ? { ...item, markers, is_completed: isCompleted ?? item.is_completed }
          : item,
      ),
    )
  }

  function advanceToNextAnnotationItem() {
    setAnnotationIndex((prev) => {
      const nextPendingIndex = annotationItems.findIndex((item, index) => index > prev && !item.is_completed)
      if (nextPendingIndex >= 0) return nextPendingIndex
      return annotationItems.length > 0 ? Math.min(prev + 1, annotationItems.length - 1) : 0
    })
  }

  async function saveAnnotationMarkers(
    markers: VideoMarker[],
    { isCompleted, advance = false }: SaveAnnotationOptions,
  ): Promise<boolean> {
    if (!token || !currentAnnotationItem || annotationSaving) return false
    if (markers.length === 0) {
      setPageError('请至少添加一个时间戳')
      return false
    }
    if (markers.some((marker) => !marker.note.trim())) {
      setPageError('每个时间戳都需要选择或填写步法')
      return false
    }

    setAnnotationSaving(true)
    setPageError('')
    try {
      const response = await apiJson<VideoAnnotationSaveResponse>('/api/v1/video-annotations', {
        method: 'POST',
        token,
        json: {
          kind: annotationKind,
          video_path: currentAnnotationItem.video_path,
          is_completed: isCompleted,
          markers: markers.map((marker) => ({
            timestamp_seconds: marker.timestamp_seconds,
            note: marker.note.trim(),
          })),
        },
      })
      replaceAnnotationItem(response.item)
      setAnnotationMarkers(response.item.markers)
      if (advance) advanceToNextAnnotationItem()
      return true
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '标注保存失败')
      return false
    } finally {
      setAnnotationSaving(false)
    }
  }

  async function saveCurrentAnnotationDraft(): Promise<boolean> {
    if (!currentAnnotationItem || annotationMarkers.length === 0) return true
    return saveAnnotationMarkers(annotationMarkers, { isCompleted: currentAnnotationItem.is_completed })
  }

  async function handleSelectAnnotationIndex(nextIndex: number) {
    if (nextIndex === annotationIndex) return
    const saved = await saveCurrentAnnotationDraft()
    if (saved) setAnnotationIndex(nextIndex)
  }

  function resolveDraftFootworkNote(): string {
    return selectedFootworkOption === FOOTWORK_OTHER_VALUE ? customFootworkNote.trim() : selectedFootworkOption
  }

  function handleAddAnnotationMarker() {
    if (!currentAnnotationItem) return
    const timestampSeconds = annotationVideoRef.current?.currentTime ?? 0
    const note = resolveDraftFootworkNote()
    if (!note) {
      setPageError('选择 Other 其他时需要填写具体步法')
      return
    }
    setPageError('')
    const nextMarkers = [...annotationMarkers, { timestamp_seconds: Number(timestampSeconds.toFixed(3)), note }].sort(
      (left, right) => left.timestamp_seconds - right.timestamp_seconds,
    )
    setAnnotationMarkers(nextMarkers)
    updateCurrentAnnotationItem(nextMarkers)
    setSelectedFootworkOption(FOOTWORK_OPTIONS[0])
    setCustomFootworkNote('')
  }

  function handleRemoveAnnotationMarker(index: number) {
    const nextMarkers = annotationMarkers.filter((_, markerIndex) => markerIndex !== index)
    setAnnotationMarkers(nextMarkers)
    updateCurrentAnnotationItem(nextMarkers)
  }

  function handleUpdateAnnotationNote(index: number, note: string) {
    const nextMarkers = annotationMarkers.map((marker, markerIndex) =>
      markerIndex === index ? { ...marker, note } : marker,
    )
    setAnnotationMarkers(nextMarkers)
    updateCurrentAnnotationItem(nextMarkers)
  }

  function getFootworkSelectValue(note: string): string {
    return FOOTWORK_OPTIONS.includes(note) ? note : FOOTWORK_OTHER_VALUE
  }

  function handleUpdateMarkerFootworkOption(index: number, value: string) {
    handleUpdateAnnotationNote(index, value === FOOTWORK_OTHER_VALUE ? '' : value)
  }

  async function handleSaveDraft() {
    await saveAnnotationMarkers(annotationMarkers, { isCompleted: currentAnnotationItem?.is_completed ?? false })
  }

  async function handleSubmitAnnotation() {
    await saveAnnotationMarkers(annotationMarkers, { isCompleted: true, advance: true })
  }

  const canModify = !!currentItem && draftAnswer.trim().length > 0 && draftAnswer.trim() !== currentItem.answer.trim()

  return (
    <div className="app">
      {!token ? (
        <div className="auth-shell">
          <div className="auth-card">
            <div className="auth-brand">
              <div className="brand-kicker">Interactive Review Platform</div>
              <h1>花滑 QA 正确选项审核平台</h1>
              <p>多个专家围绕同一份动态问题池，对正确选项表述进行通过、修改或删除审核。</p>
            </div>

            <form className="auth-form" onSubmit={(e) => void handleAuthSubmit(e)}>
              <div className="auth-mode-switch">
                <button
                  type="button"
                  className={`auth-mode-btn ${authMode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('login')
                    setAuthError('')
                    setAuthSuccess('')
                  }}
                >
                  登录
                </button>
                <button
                  type="button"
                  className={`auth-mode-btn ${authMode === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthMode('register')
                    setAuthError('')
                    setAuthSuccess('')
                  }}
                >
                  注册
                </button>
              </div>
              <div className="panel-title">
                <span className="panel-title-mark" />
                {authMode === 'login' ? '专家登录' : '专家注册'}
              </div>
              {authMode === 'login' ? (
                <>
                  <div className="form-row">
                    <label>姓名</label>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="请输入姓名" />
                  </div>
                  <div className="form-row">
                    <label>密码</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="请输入密码"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="form-row">
                    <label>姓名</label>
                    <input
                      value={registerName}
                      onChange={(e) => setRegisterName(e.target.value)}
                      placeholder="请输入真实姓名"
                    />
                  </div>
                  <div className="form-row">
                    <label>密码</label>
                    <input
                      type="password"
                      value={registerPassword}
                      onChange={(e) => setRegisterPassword(e.target.value)}
                      placeholder="至少 6 位"
                    />
                  </div>
                  <div className="form-row">
                    <label>确认密码</label>
                    <input
                      type="password"
                      value={registerConfirmPassword}
                      onChange={(e) => setRegisterConfirmPassword(e.target.value)}
                      placeholder="再次输入密码"
                    />
                  </div>
                </>
              )}
              {authError ? <div className="error">{authError}</div> : null}
              {authSuccess ? <div className="success">{authSuccess}</div> : null}
              <button
                type="submit"
                className="btn primary wide"
                disabled={authLoading}
              >
                {authLoading ? '处理中...' : authMode === 'login' ? '进入审核' : '完成注册'}
              </button>
              <div className="auth-tips">
                <span>专家用户可直接使用姓名 + 密码注册</span>
                <span>管理员保留账号：admin / admin123</span>
              </div>
            </form>
          </div>
        </div>
      ) : (
        <div className="workspace">
          <header className="workspace-topbar">
            <div className="workspace-brand">
              <div className="brand-badge">QA</div>
              <div>
                <div className="workspace-title">花滑 QA 审核工作台</div>
                <div className="workspace-subtitle">Correct Answer Review Workspace</div>
              </div>
            </div>

            <div className="workspace-center">
              <div className="page-switch">
                <button
                  className={`page-switch-btn ${activePage === 'review' ? 'active' : ''}`}
                  onClick={() => setActivePage('review')}
                >
                  QA 审核
                </button>
                <button
                  className={`page-switch-btn ${activePage === 'timestamp' ? 'active' : ''}`}
                  onClick={() => setActivePage('timestamp')}
                >
                  时间戳标注
                </button>
              </div>

              {activePage === 'review' ? (
                <>
                  <div className="control-group">
                    <span className="control-label">任务</span>
                    <select value={selectedTask} onChange={(e) => setSelectedTask(e.target.value)}>
                      {taskOptions.map((option) => (
                        <option key={option} value={option}>
                          {option === 'ALL' ? '全部' : option}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="control-group">
                    <span className="control-label">比赛类型</span>
                    <select value={selectedType} onChange={(e) => setSelectedType(e.target.value)}>
                      {typeOptions.map((option) => (
                        <option key={option} value={option}>
                          {option === 'ALL' ? '全部' : option}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button className="btn primary" onClick={() => void loadReviewItems()}>
                    同步最新数据
                  </button>
                </>
              ) : (
                <>
                  <div className="control-group fixed-label">
                    <span className="control-label">标注类型</span>
                    <span className="control-value">步法</span>
                  </div>
                  <button className="btn primary" onClick={() => void loadAnnotationItems()} disabled={annotationLoading}>
                    {annotationLoading ? '加载中...' : '同步视频列表'}
                  </button>
                </>
              )}
            </div>

            <div className="workspace-right">
              <div className="user-chip">
                <span className="status-dot" />
                {me?.name} / {me?.role}
              </div>
              <button className="btn" onClick={logout}>
                退出
              </button>
            </div>
          </header>

          <div className="workspace-stats review-stats">
            {activePage === 'review' ? (
              <>
                <div className="stat-card">
                  <div className="stat-label">当前任务</div>
                  <div className="stat-value">{selectedTask === 'ALL' ? '全部' : selectedTask}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">当前类型</div>
                  <div className="stat-value">{selectedType === 'ALL' ? '全部' : selectedType}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">已通过</div>
                  <div className="stat-value">{passedCount}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">已修改 / 已删除</div>
                  <div className="stat-value">
                    {modifiedCount} / {deletedCount}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="stat-card">
                  <div className="stat-label">标注类型</div>
                  <div className="stat-value">{ANNOTATION_KIND_TEXT[annotationKind]}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">视频范围</div>
                  <div className="stat-value compact">{ANNOTATION_KIND_HINT[annotationKind]}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">已完成</div>
                  <div className="stat-value">{annotationCompletedCount}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">待标注</div>
                  <div className="stat-value">{annotationPendingCount}</div>
                </div>
              </>
            )}
          </div>

          {pageError ? <div className="page-error">{pageError}</div> : null}

          {activePage === 'timestamp' ? (
            currentAnnotationItem ? (
              <>
                <div className="annotation-layout">
                  <aside className="annotation-side">
                    <div className="panel-header">
                      <div className="panel-title">
                        <span className="panel-title-mark" />
                        标注队列
                      </div>
                      <span className="meta-pill active">{annotationIndex + 1} / {annotationItems.length}</span>
                    </div>

                    <div className="annotation-current-card">
                      <div className="question-path">
                        <span>{currentAnnotationItem.video_group}</span>
                        <span>/</span>
                        <span>{ANNOTATION_KIND_TEXT[annotationKind]}</span>
                      </div>
                      <div className="annotation-video-name">{currentAnnotationItem.video_name}</div>
                      <div className="annotation-path">{currentAnnotationItem.video_path}</div>
                    </div>

                    <div className="selection-summary review-summary">
                      <div className="summary-item">
                        <span className="summary-label">状态</span>
                        <span className="summary-value">{currentAnnotationItem.is_completed ? '已完成' : '待标注'}</span>
                      </div>
                      <div className="summary-item">
                        <span className="summary-label">标注人</span>
                        <span className="summary-value">{currentAnnotationItem.completed_by ?? '--'}</span>
                      </div>
                    </div>

                    <section className="annotation-marker-panel">
                      <div className="section-label">当前标记</div>
                      <div className="footwork-picker">
                          <select
                            value={selectedFootworkOption}
                            onChange={(e) => setSelectedFootworkOption(e.target.value)}
                          >
                            {FOOTWORK_OPTIONS.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        {selectedFootworkOption === FOOTWORK_OTHER_VALUE ? (
                            <input
                              value={customFootworkNote}
                              onChange={(e) => setCustomFootworkNote(e.target.value)}
                              placeholder="输入该时间戳下的步法"
                            />
                        ) : null}
                      </div>
                      <button
                        className="btn primary wide"
                        onClick={handleAddAnnotationMarker}
                        disabled={annotationSaving}
                      >
                        添加当前时间
                      </button>

                      <div className="marker-list">
                        {annotationMarkers.length > 0 ? (
                          annotationMarkers.map((marker, markerIndex) => (
                            <div className="marker-row" key={`${marker.timestamp_seconds}-${markerIndex}`}>
                              <div className="marker-time">{formatTimestamp(marker.timestamp_seconds)}</div>
                              <div className="marker-footwork-fields">
                                <select
                                  value={getFootworkSelectValue(marker.note)}
                                  onChange={(e) => handleUpdateMarkerFootworkOption(markerIndex, e.target.value)}
                                  disabled={annotationSaving}
                                >
                                  {FOOTWORK_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                      {option}
                                    </option>
                                  ))}
                                </select>
                                {getFootworkSelectValue(marker.note) === FOOTWORK_OTHER_VALUE ? (
                                  <input
                                    value={marker.note}
                                    onChange={(e) => handleUpdateAnnotationNote(markerIndex, e.target.value)}
                                    disabled={annotationSaving}
                                    placeholder="输入该时间戳下的步法"
                                  />
                                ) : null}
                              </div>
                              <button
                                className="nav-control"
                                onClick={() => handleRemoveAnnotationMarker(markerIndex)}
                                disabled={annotationSaving}
                                title="删除标记"
                              >
                                ×
                              </button>
                            </div>
                          ))
                        ) : (
                          <div className="empty-inline">暂无标记</div>
                        )}
                      </div>
                    </section>

                    <div className="annotation-actions">
                      <button
                        className="btn"
                        onClick={() => void handleSelectAnnotationIndex(Math.max(0, annotationIndex - 1))}
                        disabled={annotationIndex <= 0}
                      >
                        上一个
                      </button>
                      <button
                        className="btn"
                        onClick={() => void handleSelectAnnotationIndex(Math.min(annotationItems.length - 1, annotationIndex + 1))}
                        disabled={annotationIndex >= annotationItems.length - 1}
                      >
                        下一个
                      </button>
                      <button
                        className="btn primary"
                        onClick={() => void handleSaveDraft()}
                        disabled={annotationSaving}
                      >
                        {annotationSaving ? '保存中...' : '保存草稿'}
                      </button>
                      <button
                        className="btn success"
                        onClick={() => void handleSubmitAnnotation()}
                        disabled={annotationSaving}
                      >
                        {annotationSaving ? '保存中...' : '完成标注'}
                      </button>
                    </div>
                  </aside>

                  <main className="video-stage annotation-stage">
                    <div className="stage-header">
                      <div>
                        <div className="panel-title">
                          <span className="panel-title-mark" />
                          视频时间轴
                        </div>
                        <div className="stage-subtitle">定位到步法发生时间后选择类型并添加标记。</div>
                      </div>
                      <div className="stage-tags">
                        <span className="meta-pill">{currentAnnotationItem.video_group}</span>
                        <span className={currentAnnotationItem.is_completed ? 'meta-pill status-passed' : 'meta-pill status-pending'}>
                          {currentAnnotationItem.is_completed ? '已完成' : '待标注'}
                        </span>
                      </div>
                    </div>

                    <div className="video-shell">
                      <div className="video-overlay-bar">
                        <div className="overlay-group">
                          <span className="overlay-badge warning">{currentAnnotationItem.video_name}</span>
                          <span className="overlay-badge">{ANNOTATION_KIND_TEXT[annotationKind]}</span>
                        </div>
                      </div>
                      <video
                        key={`${currentAnnotationItem.kind}-${currentAnnotationItem.video_path}`}
                        ref={annotationVideoRef}
                        className="video-player"
                        controls
                        src={currentAnnotationItem.video_uri}
                      />
                    </div>
                  </main>
                </div>

                <div className="navigator-card">
                  <div className="navigator-toolbar">
                    <div className="panel-title">
                      <span className="panel-title-mark" />
                      视频导航
                    </div>
                    <div className="navigator-text">已完成 {annotationCompletedCount} / {annotationItems.length}</div>
                  </div>
                  <div className="annotation-nav-grid">
                    {annotationItems.map((item, index) => (
                      <button
                        key={`${item.kind}-${item.video_path}`}
                        className={`nav-tile ${item.is_completed ? 'nav-passed' : 'nav-pending'} ${index === annotationIndex ? 'active' : ''}`}
                        onClick={() => void handleSelectAnnotationIndex(index)}
                        title={`${item.video_group} / ${item.video_name}`}
                      >
                        <span className="nav-index">{index + 1}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-title">暂无可标注视频</div>
                <div className="empty-text">请点击“同步视频列表”重新加载。</div>
              </div>
            )
          ) : currentItem ? (
            <>
              <div className="review-layout">
                <aside className="review-panel">
                  <div className="review-panel-scroll" ref={panelScrollRef}>
                    <div className="panel-header">
                      <div className="panel-title">
                        <span className="panel-title-mark" />
                        审核区
                      </div>
                      <div className="panel-meta">
                        <span className="meta-pill active">Q {currentIndex + 1}</span>
                        <span className={`meta-pill status-${currentItem.status}`}>{STATUS_TEXT[currentItem.status]}</span>
                      </div>
                    </div>

                    <div className="question-card">
                      <div className="question-path">
                        <span>{getTaskLabel(currentItem)}</span>
                        <span>/</span>
                        <span>{currentItem.type}</span>
                        <span>/</span>
                        <span>{currentItem.video_id}</span>
                      </div>
                      <div className="question-title">{currentItem.question}</div>
                    </div>

                    <div className="selection-summary review-summary">
                      <div className="summary-item">
                        <span className="summary-label">当前状态</span>
                        <span className="summary-value">{STATUS_TEXT[currentItem.status]}</span>
                      </div>
                      <div className="summary-item">
                        <span className="summary-label">最近修改</span>
                        <span className="summary-value">{formatBeijingTime(currentItem._modifiedAt)}</span>
                      </div>
                    </div>

                    <section className="answer-section">
                      <div className="section-label">正确选项</div>
                      <div
                        className={`answer-card ${isEditingAnswer ? 'editing' : ''}`}
                        onDoubleClick={() => {
                          setIsEditingAnswer(true)
                          setDraftAnswer(currentItem.answer)
                        }}
                      >
                        {isEditingAnswer ? (
                          <textarea
                            className="answer-editor"
                            value={draftAnswer}
                            onChange={(e) => setDraftAnswer(e.target.value)}
                          />
                        ) : (
                          <div className="answer-text">{currentItem.answer}</div>
                        )}
                      </div>
                      <div className="section-hint">双击正确选项进入编辑，仅该区域可修改。</div>
                    </section>

                    <section className="distractor-section">
                      <div className="section-label">干扰选项</div>
                      <div className="options-list readonly-options">
                        {currentItem.options.map((optionText, idx) => (
                          <div key={`${currentItem.item_key}-${idx}`} className="option-card readonly">
                            <div className="option-body">{optionText}</div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </aside>

                <main className="video-stage">
                  <div className="stage-header">
                    <div>
                      <div className="panel-title">
                        <span className="panel-title-mark" />
                        视频观察区
                      </div>
                      <div className="stage-subtitle">结合右侧视频判断正确选项表述是否合理。</div>
                    </div>
                    <div className="stage-tags">
                      <span className="meta-pill">{getTaskLabel(currentItem)}</span>
                      <span className="meta-pill">{currentItem.type}</span>
                    </div>
                  </div>

                  <div className="video-shell">
                    <div className="video-overlay-bar">
                      <div className="overlay-group">
                        <span className="overlay-badge warning">{currentItem.video_id}</span>
                        <span className="overlay-badge">{getTaskLabel(currentItem)}</span>
                      </div>
                      <div className="overlay-group">
                        <span className={`overlay-badge overlay-${currentItem.status}`}>{STATUS_TEXT[currentItem.status]}</span>
                      </div>
                    </div>
                    <video key={currentItem.item_key} className="video-player" controls src={currentItem.video_uri} />
                  </div>

                  <div className="stage-footer">
                    <div className="stage-info">
                      <span className="stage-info-label">当前片段</span>
                      <span className="stage-info-value">{currentItem.video_id}.mp4</span>
                    </div>
                  </div>
                </main>
              </div>

              <div className="navigator-card">
                <div className="navigator-toolbar">
                  <div className="panel-actions nav-actions">
                    <button className="btn danger slim" onClick={() => void handleDelete()} disabled={busyAction !== ''}>
                      删除
                    </button>
                    <button className="btn success slim" onClick={() => void handlePass()} disabled={busyAction !== ''}>
                      通过
                    </button>
                    <button
                      className="btn primary slim"
                      onClick={() => void handleModify()}
                      disabled={busyAction !== '' || !isEditingAnswer || !canModify}
                    >
                      确认修改
                    </button>
                  </div>
                  <div className="navigator-header">
                    <div className="panel-title">
                      <span className="panel-title-mark" />
                      题目导航
                    </div>
                    <div className="navigator-text">
                      {filteredItems.length > 0
                        ? `${navigatorPage * NAV_PAGE_SIZE + 1}-${Math.min((navigatorPage + 1) * NAV_PAGE_SIZE, filteredItems.length)} / ${filteredItems.length}`
                        : '0 / 0'}
                    </div>
                  </div>
                  <div className="navigator-controls">
                    <button
                      className="nav-control"
                      onClick={() => setNavigatorPage((page) => Math.max(0, page - 1))}
                      disabled={navigatorPage <= 0}
                      title="上一页"
                    >
                      ‹
                    </button>
                    <button
                      className="nav-control"
                      onClick={() => setNavigatorPage((page) => Math.min(navigatorPageCount - 1, page + 1))}
                      disabled={navigatorPage >= navigatorPageCount - 1}
                      title="下一页"
                    >
                      ›
                    </button>
                    <button
                      className="nav-control expand"
                      onClick={() => setIsNavigatorExpanded((value) => !value)}
                      title={isNavigatorExpanded ? '收起导航' : '展开导航'}
                    >
                      {isNavigatorExpanded ? '⌄' : '⌃'}
                    </button>
                  </div>
                </div>

                <div className={`navigator-grid ${isNavigatorExpanded ? 'expanded' : ''}`}>
                  {navigatorItems.map(({ item, index }) => (
                    <button
                      key={item.id}
                      className={`nav-tile nav-${item.status} ${index === currentIndex ? 'active' : ''}`}
                      onClick={() => setCurrentIndex(index)}
                      title={`${item.video_id} / ${getTaskLabel(item)}`}
                    >
                      <span className="nav-index">{index + 1}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <div className="empty-title">暂无可审核条目</div>
              <div className="empty-text">请检查筛选条件，或点击“同步最新数据”重新加载动态问题池。</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default App
