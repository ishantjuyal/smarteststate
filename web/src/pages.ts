import { quizzes, type ActiveQuiz } from '../../shared/game'

export type Topic = ActiveQuiz | 'friends'
export const topics: Topic[] = [...quizzes, 'friends']

// Match links and campaign parameters remain on the home document. Only
// these human-readable paths get a separate page, canonical and sitemap entry.
export const pages = {
  home: {
    path: '/',
    title: 'Daily India GK Quiz & Free 1v1 Games | Big Head Club',
    description:
      'Play The Big Ten, a free daily India quiz with 10 questions. Challenge a friend, a live player or a bot in Bollywood, India Trivia and maths. No sign-up needed.',
  },
  gk: {
    path: '/india-gk-quiz',
    title: 'India GK Quiz Online – Play 1v1 Trivia | Big Head Club',
    description:
      'Play a free India general knowledge quiz with a friend or a bot. Get 20 seconds per question or try 10 Indian GK practice questions with answers at your own pace.',
    heading: 'India GK quiz',
    hindi: 'भारत सामान्य ज्ञान क्विज़',
  },
  bollywood: {
    path: '/bollywood-quiz',
    title: 'Bollywood Quiz Online – Hindi Movie Trivia | Big Head Club',
    description:
      'Know Hindi cinema? Play five rounds of Bollywood trivia against a friend or a bot. Warm up with 10 guess-the-movie clues and reveal each answer.',
    heading: 'Bollywood quiz',
    hindi: 'बॉलीवुड क्विज़',
  },
  maths: {
    path: '/mental-maths-quiz',
    title: 'Mental Maths Quiz – 5 Timed Questions | Big Head Club',
    description:
      'Solve five mental maths problems in a free online match. Get 25 seconds per question, then practise percentages, ratios and more with worked examples.',
    heading: 'Mental maths quiz',
    hindi: 'मानसिक गणित क्विज़',
  },
  sprint: {
    path: '/60-second-maths-challenge',
    title: '60-Second Maths Challenge – Speed Test | Big Head Club',
    description:
      'How many sums can you solve in one minute? Race a friend or a bot in Maths Sprint. Try eight quick calculations with mental arithmetic shortcuts.',
    heading: '60-second maths challenge',
    hindi: '60 सेकंड की गणित चुनौती',
  },
  friends: {
    path: '/quiz-with-friends',
    title: 'Play Quiz Games Online With Friends – 1v1 | Big Head Club',
    description:
      'Invite a friend to a free two-player quiz. Choose India GK, Bollywood or maths and share a private link on WhatsApp. Play in your browsers without signing up.',
    heading: 'Play a quiz with friends',
    hindi: 'दोस्तों के साथ क्विज़ खेलें',
  },
}

export function topicAt(path: string) {
  return topics.find((topic) => pages[topic].path === path)
}
