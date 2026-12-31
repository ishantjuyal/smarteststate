import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ChevronDown, ChevronRight, Swords } from 'lucide-react'
import { quizzes, type ActiveQuiz, type Lang } from '../../shared/game'
import { labels } from './Competition'
import { QuizArt } from './QuizArt'
import { pages, siteName, type Topic } from './pages'
import { indiaQuestions, bollywoodQuestions } from './practiceTrivia'
import { mathsQuestions, sprintQuestions } from './practiceMaths'

type Props = { topic: Topic; lang: Lang }
type Practice = readonly [question: string, answer: string, explanation: string, source?: string]
const questions: Record<ActiveQuiz, readonly Practice[]> = {
  gk: indiaQuestions,
  bollywood: bollywoodQuestions,
  maths: mathsQuestions,
  sprint: sprintQuestions,
}

function topicName(topic: Topic, lang: Lang) {
  return lang === 'hi' ? pages[topic].hindi : pages[topic].heading
}

export function Breadcrumb({ topic, lang }: Props) {
  return (
    <div className="crumbs">
      <a href="/">{siteName}</a>
      <ChevronRight aria-hidden="true" />
      <span aria-current="page">{topicName(topic, lang)}</span>
    </div>
  )
}

export function TopicIntro({ topic, lang }: Props) {
  const l = labels(lang)
  const summary = {
    gk: l(
      'From cricket grounds to classical dance, how well do you know India? Take on a friend, a live player or Chip the bot.',
      'क्रिकेट के मैदान से शास्त्रीय नृत्य तक, आप भारत को कितना जानते हैं? किसी दोस्त, लाइव खिलाड़ी या बॉट से खेलें।',
    ),
    bollywood: l(
      'You know the film. Can you name the director? Race a friend, a live player or Chip the bot on Hindi movie trivia.',
      'फ़िल्म तो जानते हैं, निर्देशक का नाम भी याद है? हिंदी फ़िल्मों पर दोस्त, लाइव खिलाड़ी या बॉट से मुक़ाबला करें।',
    ),
    maths: l(
      'Leave the calculator behind. Solve five problems that get harder as you go, from quick sums to discounts and ratios.',
      'कैलकुलेटर के बिना पाँच सवाल हल करें। आसान जोड़ से शुरू करके छूट और अनुपात जैसे मुश्किल सवालों तक पहुँचें।',
    ),
    sprint: l(
      'How many can you solve in a minute? You and your opponent get the same sums. A wrong answer costs you three seconds.',
      'एक मिनट में कितने सवाल हल करेंगे? दोनों को एक जैसे सवाल मिलेंगे। गलत जवाब पर तीन सेकंड रुकना होगा।',
    ),
    friends: l(
      'Pick a quiz and invite one friend. You can both play for free in your browsers without signing up.',
      'क्विज़ चुनें और एक दोस्त को बुलाएँ। दोनों बिना साइन अप किए अपने ब्राउज़र में मुफ़्त खेल सकते हैं।',
    ),
  }
  return (
    <div className={'topic-intro ' + topic}>
      <div className="topic-heading">
        {topic === 'friends' ? <Swords aria-hidden="true" /> : <QuizArt quiz={topic} />}
        <div>
          <span>
            {topic === 'friends'
              ? l('Private 1v1', 'निजी 1v1')
              : topic === 'sprint'
                ? l('Maths Sprint · 1v1', 'गणित स्प्रिंट · 1v1')
                : l(
                    '5 questions · ' + (topic === 'maths' ? 25 : 20) + 's each',
                    '5 सवाल · ' + (topic === 'maths' ? 25 : 20) + ' सेकंड हरेक',
                  )}
          </span>
          <h1 id="match-title">{topicName(topic, lang)}</h1>
        </div>
      </div>
      <p>{summary[topic]}</p>
      {topic !== 'friends' && (
        <a href="#practice">
          {l('Try the warm-up', 'अभ्यास करें')} <ArrowDown />
        </a>
      )}
    </div>
  )
}

function FriendGuide({ lang }: { lang: Lang }) {
  const l = labels(lang)
  return (
    <section className="guide">
      <h2>{l('How to play a private quiz online', 'निजी क्विज़ ऑनलाइन कैसे खेलें')}</h2>
      <ol className="invite-steps">
        <li>
          <h3>{l('Pick your match', 'मैच चुनें')}</h3>
          <p>
            {l(
              'Choose India Trivia or Bollywood for five questions at 20 seconds each. Mental Maths gives you 25 seconds each. Maths Sprint puts you both on a single one-minute clock.',
              'भारत ट्रिविया या बॉलीवुड में पाँच सवालों के लिए हर बार 20 सेकंड मिलते हैं। मानसिक गणित में 25 सेकंड मिलते हैं। गणित स्प्रिंट में दोनों को एक मिनट मिलता है।',
            )}
          </p>
        </li>
        <li>
          <h3>{l('Send a private link', 'निजी लिंक भेजें')}</h3>
          <p>
            {l(
              'Tap Challenge a friend. Share on WhatsApp or copy the link into a private chat. Anyone with the link can take the second spot. It expires in 10 minutes.',
              'दोस्त को चुनौती दें दबाएँ। WhatsApp या निजी चैट में लिंक भेजें। लिंक पाने वाला कोई भी व्यक्ति जुड़ सकता है। लिंक 10 मिनट में खत्म हो जाता है।',
            )}
          </p>
        </li>
        <li>
          <h3>{l('Meet in the room', 'रूम में मिलें')}</h3>
          <p>
            {l(
              'Return to this tab so your friend can tap Accept challenge. Check their player name and tap Start match. If they miss the invite, you can send a new one.',
              'इस टैब में वापस आएँ ताकि दोस्त चुनौती स्वीकार कर सके। नाम जाँचकर मैच शुरू करें। लिंक खत्म हो जाए तो नया भेज सकते हैं।',
            )}
          </p>
        </li>
      </ol>
      <p>
        {l('Can’t play at the same time? Try ', 'एक साथ नहीं खेल सकते? ')}
        <a href="/">{l('The Big Ten daily Bollywood quiz', 'द बिग टेन डेली बॉलीवुड क्विज़')}</a>
        {l(
          ' and compare scores before midnight in India.',
          ' खेलें और भारत में आधी रात से पहले अपने स्कोर मिलाएँ।',
        )}
      </p>
    </section>
  )
}

export function TopicGuide({ topic, lang }: Props) {
  if (topic === 'friends') return <FriendGuide lang={lang} />
  const l = labels(lang)
  const [heading, tip] = {
    gk: [
      '10 India GK questions with answers',
      'Give yourself a point for each right answer. These general knowledge questions are just for practice. Your daily streak and weekly points stay as they are.',
    ],
    bollywood: [
      '10 Bollywood quiz questions with answers',
      'Guess the Hindi movie from each clue. At a party, take turns reading the clues aloud and give the first person to name the film a point.',
    ],
    maths: [
      '8 mental maths questions with worked answers',
      'Try solving each problem two ways. The first answer shows how rounding can make a bill easier to add up. Can you spot where the same trick saves time on the next question?',
    ],
    sprint: [
      '8 speed maths questions and shortcuts',
      'Give yourself a minute and try all eight. If a sum slows you down, look for a pair of numbers that make a round ten or a hundred.',
    ],
  }[topic]
  return (
    <section className="guide practice" id="practice" lang="en">
      <h2>{heading}</h2>
      <p>{tip} Tap a question to reveal the answer.</p>
      {questions[topic].map(([question, answer, explanation, source], i) => (
        <details key={question}>
          <summary>
            <span>{i + 1}</span>
            {question}
            <ChevronDown aria-hidden="true" />
          </summary>
          <p>
            <strong>{answer}</strong> {explanation}
            {source && (
              <>
                {' '}
                <a href={source} target="_blank" rel="noreferrer" aria-label={'Source for ' + answer}>
                  Source <ArrowUpRight aria-hidden="true" />
                </a>
              </>
            )}
          </p>
        </details>
      ))}
      <a className="back-to-match" href="#matches" lang={lang}>
        {l('Play a match', 'मैच खेलें')} <ArrowUp />
      </a>
    </section>
  )
}

export function Explore({ topic, lang }: { topic?: Topic; lang: Lang }) {
  const l = labels(lang)
  const teasers = {
    gk: l('10 trivia questions', 'भारत के बारे में 10 सवाल'),
    bollywood: l('Guess 10 Hindi films', '10 हिंदी फ़िल्में पहचानें'),
    maths: l('8 everyday problems', 'रोज़मर्रा के 8 सवाल'),
    sprint: l('8 arithmetic shortcuts', 'गणित की 8 तरकीबें'),
  }
  return (
    <section className="explore">
      <div className="row">
        <h2>{l(topic ? 'More quizzes' : 'Quiz warm-ups', topic ? 'और क्विज़' : 'क्विज़ का अभ्यास')}</h2>
        {topic !== 'friends' && (
          <a className="friend-link" href={pages.friends.path}>
            <Swords aria-hidden="true" /> {l('Play a quiz with friends', 'दोस्तों के साथ क्विज़ खेलें')}{' '}
            <ArrowRight />
          </a>
        )}
      </div>
      <div className="topic-links">
        {quizzes
          .filter((id) => id !== topic)
          .map((id) => (
            <a key={id} className={id} href={pages[id].path}>
              <QuizArt quiz={id} />
              <span>
                {id === 'sprint' ? l('Maths Sprint', 'गणित स्प्रिंट') : topicName(id, lang)}
                <small>{teasers[id]}</small>
              </span>
              <ArrowRight aria-hidden="true" />
            </a>
          ))}
      </div>
      {!topic ? (
        <details className="daily-about">
          <summary>
            {l('How does the daily Bollywood quiz work?', 'डेली बॉलीवुड क्विज़ कैसे खेलें?')}
            <ChevronDown aria-hidden="true" />
          </summary>
          <p>
            {l(
              'The Big Ten is a free daily quiz about Hindi films. Everyone gets the same ten questions in English. Play once a day as a guest, take a break and resume in the same browser. Finish by midnight IST to keep your streak, whatever your score. Share the result with friends without giving away any answers.',
              'द बिग टेन में रोज़ हिंदी फ़िल्मों पर दस सवाल मिलते हैं। सभी के लिए सवाल एक जैसे और अंग्रेज़ी में हैं। मुफ़्त में गेस्ट बनकर खेलें और उसी ब्राउज़र में जहाँ छोड़ा था वहीं से जारी रखें। स्कोर कुछ भी हो, स्ट्रीक के लिए भारत में आधी रात तक पूरा करें। जवाब बताए बिना दोस्तों के साथ नतीजा शेयर करें।',
            )}
          </p>
        </details>
      ) : (
        topic !== 'friends' && (
          <a className="daily-link" href="/">
            {l('Play The Big Ten daily Bollywood quiz', 'द बिग टेन डेली बॉलीवुड क्विज़ खेलें')} <ArrowRight />
          </a>
        )
      )}
    </section>
  )
}
