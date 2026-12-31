import { createRoot, hydrateRoot } from 'react-dom/client'
import { defaultQuiz, isQuiz } from '../../shared/game'
import { App } from './main'
import { topicAt } from './pages'
import '@fontsource-variable/fraunces'
import '@fontsource-variable/dm-sans'
import './account.css'
import './daily.css'
import './friend.css'
import './style.css'
import './explore.css'

const root = document.getElementById('root')!
const topic = topicAt(location.pathname)
const params = new URLSearchParams(location.search)
// A daily result identifies its edition without changing the player's match preference.
const linked = params.has('daily') ? null : params.get('quiz')
const saved = localStorage.getItem('quiz')
const pageQuiz = isQuiz(topic) ? topic : defaultQuiz
const quiz = isQuiz(topic) ? topic : isQuiz(linked) ? linked : isQuiz(saved) ? saved : defaultQuiz
const lang = localStorage.getItem('lang') === 'hi' ? 'hi' : 'en'
const invite = sessionStorage.getItem('friend-room') ?? undefined
const app = <App topic={topic} initialQuiz={quiz} initialLang={lang} initialInvite={invite} />

// The static document represents a fresh guest. Render saved preferences and
// private invitations directly when they differ from that public snapshot.
if (lang === 'en' && quiz === pageQuiz && invite === undefined) hydrateRoot(root, app)
else createRoot(root).render(app)
