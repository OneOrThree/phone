import { gsap } from 'gsap';

const motion = gsap.matchMedia();

// 핵심 콘텐츠는 기본 상태에서 보이며, 모션을 허용한 기기에서만 연출한다.
motion.add('(prefers-reduced-motion: no-preference)', () => {
  if (window.scrollY > 24 || window.location.hash) return;
  gsap.timeline({ defaults: { ease: 'power3.out', clearProps: 'transform,opacity' } })
    .from('.line-mask > span', { yPercent: 105, duration: 0.85, stagger: 0.08 })
    .from('.hero-kicker, .hero-description, .hero-actions', { opacity: 0, y: 12, duration: 0.55, stagger: 0.06 }, 0.12)
    .from('.hero-raft', { opacity: 0, y: 24, duration: 1 }, 0.1)
    .from('.hero-note, .focus-tag, .hero-fish', { opacity: 0, y: 8, duration: 0.45, stagger: 0.07 }, 0.45);
});

motion.add('(min-width: 960px) and (min-height: 700px) and (prefers-reduced-motion: no-preference)', () => {
  document.documentElement.classList.add('has-story-motion');
  const captions = ['고양이도 당신의 집중을 응원하고 있어요.', '조금 더 근사해진 우리 섬', '오늘도 수고했어, 우리.'];
  const steps = Array.from(document.querySelectorAll<HTMLElement>('.journey-step'));
  const scenes = Array.from(document.querySelectorAll<HTMLElement>('.journey-scene'));
  const caption = document.querySelector<HTMLElement>('.journey-caption')!;
  const heroElement = document.querySelector<HTMLElement>('.hero')!;
  let activeScene = -1;
  let transition: gsap.core.Tween | undefined;
  let growth: gsap.core.Tween | undefined;

  // 멈춘 스크롤 위치에 반투명한 두 장면이 남지 않도록 전환 자체는 끝까지 재생한다.
  function showScene(animate = true) {
    const next = steps.reduce((last, step, index) => step.querySelector('h2')!.getBoundingClientRect().top <= window.innerHeight * 0.6 ? index : last, 0);
    if (activeScene === next) return;
    const wasInitialized = activeScene !== -1;
    activeScene = next;
    caption.textContent = captions[next];
    caption.dataset.scene = String(next);
    transition?.kill();
    growth?.kill();
    transition = gsap.to(scenes, { autoAlpha: (index: number) => index === next ? 1 : 0, duration: animate && wasInitialized ? 0.35 : 0, ease: 'power2.out' });
    gsap.set('.island-after', { opacity: next === 1 && animate ? 0 : 1, scale: 1 });
    if (next === 1 && animate) {
      growth = gsap.to('.island-after', { opacity: 1, duration: 0.6, delay: 0.2, ease: 'power2.inOut' });
    }
  }
  showScene(false);
  const moveHero = gsap.quickTo('.hero-art', 'y', { duration: 0.4, ease: 'power2.out' });
  const rotateHero = gsap.quickTo('.hero-art', 'rotation', { duration: 0.4, ease: 'power2.out' });
  let frame = 0;
  let disposed = false;

  // 스크롤 위치를 재설정하지 않고, 한 프레임에 한 번만 현재 장면을 확인한다.
  function updateScene() {
    frame = 0;
    const heroProgress = Math.min(1, Math.max(0, window.scrollY / heroElement.offsetHeight));
    showScene();
    moveHero(heroProgress * 32);
    rotateHero(heroProgress * 1.2);
  }
  function scheduleUpdate() {
    if (!disposed && !frame) frame = requestAnimationFrame(updateScene);
  }
  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  const layoutObserver = new ResizeObserver(scheduleUpdate);
  layoutObserver.observe(heroElement);
  layoutObserver.observe(document.querySelector('.journey')!);
  document.fonts.ready.then(scheduleUpdate);
  scheduleUpdate();
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    layoutObserver.disconnect();
    window.removeEventListener('scroll', scheduleUpdate);
    window.removeEventListener('resize', scheduleUpdate);
    transition?.kill();
    growth?.kill();
    gsap.set([...scenes, document.querySelector('.island-after')!], { clearProps: 'opacity,visibility,transform' });
    document.documentElement.classList.remove('has-story-motion');
  };
});

const header = document.querySelector('.site-header');
const hero = document.querySelector('.hero');
if (hero && header) {
  new IntersectionObserver(([entry]) => header.classList.toggle('is-scrolled', !entry.isIntersecting), { threshold: 0.2 }).observe(hero);
}

document.querySelectorAll<HTMLButtonElement>('.cat-option').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.cat-option').forEach((option) => {
      const selected = option === button;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-pressed', String(selected));
    });
    const name = button.querySelector('span')?.textContent ?? '고양이';
    const message = document.querySelector('.cat-message');
    if (message) message.textContent = `↳ ${name}와 함께, 첫 집중을 기다리는 중.`;
    const joinCat = document.querySelector<HTMLImageElement>('.join-cat');
    if (joinCat) {
      joinCat.src = `/assets/cat-${button.dataset.cat}.webp`;
      joinCat.alt = `함께 섬으로 떠날 ${name}`;
    }
  });
});

const form = document.querySelector<HTMLFormElement>('#signup-form')!;
const emailInput = document.querySelector<HTMLInputElement>('#email')!;
const status = document.querySelector<HTMLElement>('#form-status')!;
const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
const submitLabel = submit.querySelector<HTMLElement>('.submit-label')!;
const success = document.querySelector<HTMLElement>('#signup-success')!;
let pending = false;
submit.disabled = false;

function clearErrors() {
  form.querySelectorAll('.field-error').forEach((element) => { element.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((element) => element.removeAttribute('aria-invalid'));
  status.textContent = '';
}

form.addEventListener('input', () => {
  if (!pending) clearErrors();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (pending) return;
  clearErrors();
  const data = new FormData(form);
  const email = emailInput.value.trim().toLowerCase();
  emailInput.value = email;
  let firstInvalid: HTMLInputElement | null = null;
  if (!email || !emailInput.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    document.querySelector('#email-error')!.textContent = '소식을 받을 이메일 주소를 정확히 입력해 주세요.';
    emailInput.setAttribute('aria-invalid', 'true');
    firstInvalid = emailInput;
  }
  const platform = data.get('platform');
  if (platform !== 'ios' && platform !== 'android') {
    document.querySelector('#platform-error')!.textContent = '사용하는 기기를 선택해 주세요.';
    form.querySelectorAll<HTMLInputElement>('[name="platform"]').forEach((input) => input.setAttribute('aria-invalid', 'true'));
    firstInvalid ??= form.querySelector<HTMLInputElement>('[name="platform"]');
  }
  if (!data.has('ageConfirmed') || !data.has('consent')) {
    document.querySelector('#consent-error')!.textContent = '만 14세 이상 확인과 개인정보 수집·이용 동의가 필요해요.';
    form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => {
      if (!input.checked) {
        input.setAttribute('aria-invalid', 'true');
        firstInvalid ??= input;
      }
    });
  }
  if (firstInvalid) { firstInvalid.focus(); return; }

  pending = true;
  submit.disabled = true;
  submit.classList.add('is-loading');
  submitLabel.textContent = '신청하고 있어요';
  form.setAttribute('aria-busy', 'true');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch('/api/preregister', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, platform, ageConfirmed: true, consent: true, website: data.get('website') ?? '' }),
      signal: controller.signal,
    });
    const result: { ok?: boolean; code?: string } = await response.json();
    if (!response.ok || result.ok !== true) {
      status.textContent = result.code === 'RATE_LIMITED'
        ? '신청이 잠시 몰리고 있어요. 잠시 후 다시 시도해 주세요.'
        : result.code === 'INVALID_REQUEST'
          ? '이메일과 신청 내용을 다시 확인해 주세요.'
          : '신청 완료를 확인하지 못했어요. 잠시 후 다시 시도하거나 이메일로 문의해 주세요.';
      return;
    }
    document.querySelector('#registered-email')!.textContent = email;
    form.hidden = true;
    success.hidden = false;
    success.focus({ preventScroll: true });
    form.reset();
  } catch {
    status.textContent = '연결이 지연되어 신청 완료를 확인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  } finally {
    clearTimeout(timeout);
    pending = false;
    submit.disabled = false;
    submit.classList.remove('is-loading');
    submitLabel.textContent = '출시 알림 신청하기';
    form.removeAttribute('aria-busy');
  }
});

document.querySelector('#signup-again')?.addEventListener('click', () => {
  success.hidden = true;
  form.hidden = false;
  document.querySelector('#registered-email')!.textContent = '';
  clearErrors();
  emailInput.focus();
});

const year = document.querySelector('#year');
if (year) year.textContent = String(new Date().getFullYear());
if (import.meta.hot) import.meta.hot.dispose(() => motion.revert());
