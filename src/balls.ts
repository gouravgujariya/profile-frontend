/**
 * Small green balls that drift behind the About page, with a button to pause
 * them. Phones and visitors who ask their device for less motion get none: a
 * ball that stands still could sit under a word for good.
 */
interface Ball {
  x: number;
  y: number;
  radius: number;
  speedX: number;
  speedY: number;
  opacity: number;
  phase: number;
}

const MARGIN = 10;
const between = (low: number, high: number): number => low + Math.random() * (high - low);
const wrap = (value: number, limit: number): number =>
  value < -MARGIN ? limit + MARGIN : value > limit + MARGIN ? -MARGIN : value;

const canvas = document.createElement("canvas");
const context = canvas.getContext("2d");
canvas.className = "balls";
canvas.setAttribute("aria-hidden", "true");

const none = matchMedia("(prefers-reduced-motion: reduce), (max-width: 40rem)");
const toggle = document.getElementById("motion");
const balls: Ball[] = [];
let color = "";
let paused = false;
let running = false;
let clock = 0;
let last = 0;

function draw(): void {
  if (!context) return;
  context.clearRect(0, 0, innerWidth, innerHeight);
  for (const ball of balls) {
    const y = ball.y + Math.sin(clock / 1.4 + ball.phase) * 3;
    context.globalAlpha = ball.opacity;
    context.fillStyle = color;
    context.beginPath();
    context.arc(ball.x, y, ball.radius, 0, Math.PI * 2);
    context.fill();
    // The highlight makes it a ball instead of a dot.
    context.globalAlpha = ball.opacity / 2;
    context.fillStyle = "#ffffff";
    context.beginPath();
    context.arc(
      ball.x - ball.radius * 0.35,
      y - ball.radius * 0.35,
      ball.radius * 0.32,
      0,
      Math.PI * 2,
    );
    context.fill();
  }
}

function move(now: number): void {
  if (paused || none.matches) {
    running = false;
    return;
  }
  const seconds = Math.min(0.05, (now - last) / 1000);
  last = now;
  clock += seconds;
  for (const ball of balls) {
    ball.x = wrap(ball.x + ball.speedX * seconds, innerWidth);
    ball.y = wrap(ball.y + ball.speedY * seconds, innerHeight);
  }
  draw();
  requestAnimationFrame(move);
}

/** Fits the balls to the window and the colour scheme, and starts or stops them. */
function update(): void {
  const scale = Math.min(2, devicePixelRatio);
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  context?.setTransform(scale, 0, 0, scale, 0, 0);
  color = getComputedStyle(document.documentElement).getPropertyValue("--action");
  const count = Math.round(Math.min(26, Math.max(10, (innerWidth * innerHeight) / 50_000)));
  while (balls.length < count) {
    balls.push({
      x: between(0, innerWidth),
      y: between(0, innerHeight),
      radius: between(2.5, 6.5),
      speedX: between(-7, 7),
      speedY: between(-6, 6),
      opacity: between(0.25, 0.55),
      phase: between(0, Math.PI * 2),
    });
  }
  balls.length = none.matches ? 0 : count;
  draw();
  if (toggle) {
    toggle.hidden = none.matches;
    toggle.textContent = paused ? "Play motion" : "Pause motion";
  }
  if (!running && !paused && !none.matches) {
    running = true;
    requestAnimationFrame(move);
  }
}

if (context) {
  document.body.prepend(canvas);
  addEventListener("resize", update);
  none.addEventListener("change", update);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", update);
  toggle?.addEventListener("click", () => {
    paused = !paused;
    update();
  });
  update();
}
