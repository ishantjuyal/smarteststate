// Regenerate the social preview and Instagram carousel from local brand assets.
// Run from the repository root with node scripts/brand.mjs.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const uri = (mime, path) => 'data:' + mime + ';base64,' + readFileSync(path).toString('base64')
const font = (family) =>
  uri(
    'font/woff2',
    'node_modules/@fontsource-variable/' + family + '/files/' + family + '-latin-wght-normal.woff2',
  )
const icon = uri('image/svg+xml', 'web/public/favicon.svg')
const mascot = uri('image/webp', 'web/public/big-head.webp')
const style = `
  @font-face{font-family:Fraunces;font-weight:100 900;src:url(${font('fraunces')})}
  @font-face{font-family:DM;font-weight:100 1000;src:url(${font('dm-sans')})}
  *{box-sizing:border-box}
  body{margin:0;color:#201c26;background:#ffdc60;font:700 38px/1.2 DM;letter-spacing:-.035em}
  main{position:relative;isolation:isolate;height:100vh;padding:68px 74px;overflow:hidden}
  main:before,main:after{position:absolute;content:'';inset:0;z-index:-1}
  main:before{background:repeating-conic-gradient(from 8deg at 80% 50%,#fff5c033 0 10deg,transparent 10deg 20deg);mask-image:linear-gradient(70deg,transparent,#000)}
  main:after{background:radial-gradient(#ad641445 2px,transparent 3px) 0 0/13px 13px;mask-image:radial-gradient(ellipse 37% 54% at bottom right,black,transparent),radial-gradient(ellipse 35% 55% at top left,black,transparent)}
  header{display:flex;align-items:center;gap:15px;font:900 53px/1 Fraunces;letter-spacing:-.05em}
  header img{width:77px}
  h1,h2{margin:0;font:880 103px/.99 Fraunces;letter-spacing:-.061em}
  .preview h1{margin:70px 0 45px}
  .preview p{font-size:34px;max-width:570px;margin:0;font-weight:650;line-height:1.32}
  .runner{position:absolute;right:40px;width:510px;top:153px;transform:rotate(-6deg)}
  .slide{display:flex;flex-direction:column;justify-content:space-between}
  .slide header{font-size:49px}
  header b{margin-left:auto;padding:12px 28px;background:#fffef8;border:4px solid;border-radius:45px;font:850 28px DM;letter-spacing:.1em}
  .slide h1{font-size:100px;line-height:1.06}
  .flight{display:flex;align-items:center;background:#fffcf4;box-shadow:10px 11px #201c26;border:5px solid;border-radius:36px;height:260px;transform:rotate(-3deg)}
  .ticket{padding:22px 50px;flex:1}
  .ticket small{font:850 28px DM;letter-spacing:.13em}
  .ticket strong{font:900 132px/1 DM;display:block;color:#673dd5;letter-spacing:.03em}
  .flight img{width:297px;margin-right:30px}
  .stub{height:100%;padding:25px 35px;border-left:5px dashed #201c26}
  .barcode{height:100%;width:85px;background:repeating-linear-gradient(#201c26 0 4px,transparent 4px 7px,#201c26 7px 18px,transparent 18px 26px,#201c26 26px 29px,transparent 29px 36px)}
  .answers{display:grid;grid-template-columns:1fr 1fr;gap:24px}
  .answers span{border:4px solid;border-radius:24px;font:800 45px DM;letter-spacing:-.029em;background:#fffef8;box-shadow:0 7px #201c26;display:flex;align-items:center;gap:22px;padding:26px}
  .answers b{font-size:34px;color:#6035cc;background:#ede6ff;padding:13px 22px;border-radius:16px}
  footer{display:flex;align-items:center;justify-content:space-between;font-size:34px}
  .stamp{color:white;background:#6840db;border:4px solid #201c26;padding:19px 40px;border-radius:60px;box-shadow:0 6px #201c26}
  .reveal{text-align:center;background:#ede8ff}
  .reveal:before{background:repeating-conic-gradient(from 5deg at 50% 48%,#fff7 0 10deg,transparent 10deg 20deg)}
  .reveal:after{display:none}
  .reveal h1{font-size:119px}
  .reveal h2{font-size:70px;margin-bottom:24px}
  .reveal small{display:inline-block;padding:12px 26px;border-radius:50px;border:4px solid;background:#a5efc7;font:800 31px DM;margin-bottom:22px}
  .reveal p{margin:0;line-height:1.3;font-weight:620;font-size:39px;letter-spacing:-.025em}
  .reveal .mascot{width:590px;align-self:center;transform:rotate(-4deg)}
  .reveal .stamp{align-self:center;font-size:34px}
`
const wordmark = `<img src="${icon}">Big Head Club`
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  async function render(path, width, height, content) {
    await page.setViewportSize({ width, height })
    await page.setContent(
      `<!doctype html><html lang="en"><meta charset="utf-8"><style>${style}</style>${content}</html>`,
    )
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => i.decode()))
    })
    await page.screenshot({ path })
  }
  await render(
    'web/public/big-head-club.png',
    1200,
    630,
    `<main class="preview">
     <header>${wordmark}</header>
     <h1>Let it go to<br>your head.</h1>
     <p>One daily quiz. Head-to-head<br>matches in Trivia and Maths.</p>
     <img class="runner" src="${mascot}">
  </main>`,
  )
  await render(
    'docs/instagram-1.png',
    1080,
    1350,
    `<main class="slide">
    <header>${wordmark}<b>INDIA TRIVIA</b></header>
    <h1>Your boarding pass<br>says IXC. Where<br>are you landing?</h1>
    <div class="flight">
      <div class="ticket"><small>DESTINATION</small><strong>IXC</strong></div>
      <img src="${mascot}">
      <div class="stub"><div class="barcode"></div></div>
    </div>
    <div class="answers"><span><b>A</b> Jaipur</span><span><b>B</b> Chennai</span><span><b>C</b> Chandigarh</span><span><b>D</b> Indore</span></div>
    <footer>Lock in your guess.<span class="stamp">Swipe to reveal &nbsp; →</span></footer>
  </main>`,
  )
  await render(
    'docs/instagram-2.png',
    1080,
    1350,
    `<main class="slide reveal">
    <header>${wordmark}<b>INDIA TRIVIA</b></header>
    <div><small>ANSWER C</small><h1>Chandigarh.</h1></div>
    <img class="mascot" src="${mascot}">
    <div><h2>One down. Up for ten?</h2><p>Play The Big Ten, our daily Bollywood quiz.<br>Send your score to the group chat.</p></div>
    <div class="stamp">Play at bigheadquiz.com &nbsp; →</div>
  </main>`,
  )
} finally {
  await browser.close()
}
