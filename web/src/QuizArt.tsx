import type { ActiveQuiz } from '../../shared/game'

// Small screen-printed emblems for the topic picker.
export function QuizArt({ quiz }: { quiz: ActiveQuiz }) {
  return (
    <svg
      className="quiz-art"
      viewBox="0 0 68 64"
      aria-hidden="true"
      fill="none"
      stroke="#201d2a"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {quiz === 'gk' ? (
        <>
          <circle cx="34" cy="32" r="27" stroke="none" fill="#ffc66f" />
          <path d="M4 52h60v5H4z" fill="#ef9763" />
          {[6, 54].map((x) => (
            <g key={x} transform={'translate(' + x + ' 0)'}>
              <path d="M0 52l2-30h4l2 30Z" fill="#fff7e3" />
              <path d="M0 23h8L4 15z" fill="#72d2b8" />
              <path d="M0 32h8M0 42h8" />
            </g>
          ))}
          <path d="M16 52V33h36v19" fill="#fff5d7" />
          <path d="M16 33q-3-4 3-9 7 5 4 9M45 33q-3-4 4-9 6 5 3 9" fill="#71d2b7" />
          <path d="M26 29C18 17 33 16 34 9c2 7 16 8 8 20Z" fill="#fff9ea" />
          <path d="M23 52V29h22v23Z" fill="#fffdf3" />
          <path d="M34 9V4M19 40v3m30-3v3" />
          <path d="M28 52V42q0-5 6-8 6 3 6 8v10" fill="#7062bf" />
        </>
      ) : quiz === 'bollywood' ? (
        <>
          <circle cx="34" cy="32" r="27" stroke="none" fill="#ffbdcf" />
          <g transform="rotate(-8 35 32)">
            <rect x="12" y="27" width="44" height="26" rx="3" fill="#332b48" />
            <path d="M12 27h44v8H12zM12 27l-2-8L52 8l2 8z" fill="#fffdf2" />
            <path
              d="M16 34l6-7h7l-6 7zm16 0 6-7h7l-6 7zm15 0 6-7h3v4l-2 3zM16 25l3-8 7-2-3 8zm15-4 3-8 7-2-3 8zm14-4 3-8 4-1 1 4-1 3Z"
              fill="#282434"
              stroke="none"
            />
            <path d="M19 41h12m-12 6h23m-6-6h8" stroke="#fffdf2" />
          </g>
          <path d="m54 36 4 6 7 1-5 5 1 7-7-3-6 3 1-7-5-5 7-1Z" fill="#ffdb44" />
        </>
      ) : quiz === 'maths' ? (
        <>
          <circle cx="34" cy="32" r="27" stroke="none" fill="#99e7c7" />
          <g transform="rotate(-12 34 32)">
            <rect x="15" y="7" width="38" height="51" rx="6" fill="#9181fc" />
            <rect x="20" y="12" width="28" height="13" rx="3" fill="#fffcea" />
            <path
              d="M41 16h3v5m-21 11h3m7 0h3m7 0h2m-22 8h3m7 0h3m7 0h2m-22 8h3m7 0h3m7 0h2"
              strokeWidth="4"
            />
          </g>
        </>
      ) : (
        <>
          <circle cx="34" cy="32" r="27" stroke="none" fill="#d0bfff" />
          <path d="M26 5h16v7H26zM34 11v6m14 5 6-7m-2-2 5 5" fill="#fff" />
          <circle cx="34" cy="36" r="22" fill="#ff9b88" />
          <circle cx="34" cy="36" r="17" fill="#fffdf4" />
          <path d="m39 22-15 16h8l-3 12 15-17h-8Z" fill="#ffdb44" />
        </>
      )}
    </svg>
  )
}
