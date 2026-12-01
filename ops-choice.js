(() => {
  'use strict';

  function mount({ E, map, resume, refresh, playSound }) {
    const board = document.createElement('div');
    board.className = 'ops-board';
    map.before(board);
    board.innerHTML = `
      <div class="ops-map-frame">
        <button id="ops-shop" class="ops-shop" type="button" hidden></button>
        ${[1, 2, 3].map(region => `<button class="ops-target" type="button" data-region="${region}" hidden>
          ${region}<small class="ops-urgency"></small><small class="ops-trip"></small>
        </button>`).join('')}
        <p id="ops-status" class="ops-status" role="status" hidden></p>
      </div>
      <p id="ops-route-hint" class="ops-route-hint" role="status" hidden></p>
      <div id="ops-choice" class="ops-choice" role="group" aria-labelledby="ops-title" hidden>
        <p id="ops-title" class="ops-title" aria-live="polite"></p>
        <p class="ops-demand"><span class="ops-incoming"></span><span class="ops-available"></span></p>
        <div class="ops-actions">
          <button id="ops-call" class="prime" type="button" aria-describedby="ops-current-pay ops-cost"></button>
          <button id="ops-keep" type="button"></button>
        </div>
        <p class="ops-payroll"><span id="ops-current-pay"></span><span id="ops-cost"></span></p>
      </div>`;
    board.querySelector('.ops-map-frame').prepend(map);
    const shop = board.querySelector('#ops-shop');
    const choice = board.querySelector('#ops-choice');
    const title = board.querySelector('#ops-title');
    const incoming = board.querySelector('.ops-incoming');
    const available = board.querySelector('.ops-available');
    const call = board.querySelector('#ops-call');
    const keep = board.querySelector('#ops-keep');
    const current_pay = board.querySelector('#ops-current-pay');
    const cost = board.querySelector('#ops-cost');
    const status = board.querySelector('#ops-status');
    const targets = [...board.querySelectorAll('.ops-target')];
    const route_hint = board.querySelector('#ops-route-hint');
    let game, wave, pending, announced, route_pending, route_announced, was_running, calls, pickup;

    function sync(state) {
      if (state === game && state.wave === wave) return;
      if (state !== game) route_announced = false;
      game = state;
      wave = state.wave;
      pending = false;
      route_pending = false;
      announced = false;
      was_running = false;
      calls = [];
      pickup = null;
    }

    function readyStops(state) {
      const stops = new Map();
      for (const order of state.orders) {
        if (order.wave === state.wave && order.outcome === null && order.rider === null && order.ready <= state.minute &&
            !stops.has(order.region)) stops.set(order.region, order);
      }
      return stops;
    }

    function afterStep(state, running, stop) {
      sync(state);
      if (state.phase !== 'playing') return;
      if (!announced && state.minute === E.profiles[wave].surge) {
        announced = true;
        pending = true;
        was_running = running;
        if (running) stop();
      } else if (running && !route_announced && state.priority === null && readyStops(state).size >= 2) {
        route_announced = true;
        route_pending = true;
        was_running = true;
        stop();
      }
    }

    function callRider() {
      if (game.staff >= E.cap(game)) return false;
      const rider_index = game.staff;
      if (!E.setStaff(game, rider_index + 1)) return false;
      const rider = game.riders[rider_index];
      calls.push({ rider, minute: game.minute, current_job: rider.job });
      playSound('up');
      return true;
    }

    function keepChoice() {
      pending = false;
      route_pending = false;
      was_running = false;
    }

    function choose(add_rider) {
      if (choice.hidden || (add_rider && !callRider())) return;
      if (!add_rider) playSound('select');
      const should_resume = was_running;
      keepChoice();
      if (should_resume) resume();
      refresh();
      document.getElementById('play')?.focus({ preventScroll: true });
    }

    call.onclick = () => choose(true);
    keep.onclick = () => choose(false);
    shop.onclick = () => {
      if (!shop.hidden && callRider()) refresh();
    };
    for (const target of targets) {
      target.onclick = () => {
        if (target.hidden) return;
        const id = target.dataset.order;
        if (E.prioritize(game, game.priority === id ? null : id)) {
          playSound('select');
          if (route_pending) {
            const should_resume = was_running;
            keepChoice();
            if (should_resume) resume();
          }
          refresh();
        }
      };
    }

    function render(state, lang, live) {
      sync(state);
      const local = (en, ko) => lang === 'ko' ? ko : en;
      const capped = state.staff >= E.cap(state);
      const focused = document.activeElement;
      choice.hidden = !live || !pending;
      shop.hidden = !live || pending || route_pending;
      shop.disabled = capped;
      shop.textContent = capped ? local('Roster full', '라이더 한도') : local('+ Rider', '+ 라이더');
      shop.setAttribute('aria-label', capped ? shop.textContent : local('Call one rider from the shop', '가게에서 라이더 1명 호출'));
      if (!choice.hidden) {
        const idle = state.riders.filter(r => !r.benched && r.job === null && r.openAt <= state.minute).length;
        const upcoming = state.plan.filter(o => state.minute <= o.t && o.t < state.minute + 4).length;
        const next_rider = state.riders[state.staff];
        const scheduled_delay = Math.max(0, (next_rider?.openAt ?? state.minute) - state.minute);
        const delay = next_rider?.benchedAt === state.minute ? scheduled_delay : Math.max(scheduled_delay, E.callup(state));
        const rate = E.wageRate(state);
        const wage = '¤' + rate.toFixed(2);
        const payroll = '¤' + (E.paidRiders(state) * rate).toFixed(2);
        const heading = local('Rush incoming', '주문 폭주 예고');
        if (title.textContent !== heading) title.textContent = heading;
        incoming.textContent = local(`Next 4 min · ${upcoming} ${upcoming === 1 ? 'order' : 'orders'}`, `앞으로 4분 · 주문 ${upcoming}건`);
        available.textContent = local(`${idle} ${idle === 1 ? 'rider' : 'riders'} free`, `즉시 배차 ${idle}명`);
        call.textContent = local('Call 1 rider', '1명 호출');
        call.disabled = capped;
        keep.textContent = local('Keep staff', '인원 유지');
        current_pay.textContent = local(`Now ${payroll}/min`, `현재 ${payroll}/분`);
        if (capped) cost.textContent = local('Roster full', '라이더 한도 도달');
        else if (next_rider?.job != null) cost.textContent = local(`Already paid · ${wage}/min after delivery`, `이미 지급 중 · 배달 후에도 분당 ${wage}`);
        else if (delay === 0) cost.textContent = local(`Joins now · +${wage}/min`, `즉시 합류 · +${wage}/분`);
        else cost.textContent = local(`Joins in ${delay} min · +${wage}/min`, `${delay}분 후 합류 · +${wage}/분`);
      }

      calls = calls.filter(({ rider, minute, current_job }) => {
        const order = state.orders.find(o => o.wave === wave && o.rider === rider.id &&
          o.id !== current_job && o.dispatchedAt >= minute);
        if (order) pickup = order;
        return !order && !rider.benched;
      });
      if (pickup && state.minute > pickup.dispatchedAt + 5) pickup = null;
      for (const order of state.orders) {
        if (order.wave === wave && order.prioritized && order.dispatchedAt + 5 >= state.minute &&
            (!pickup || order.dispatchedAt > pickup.dispatchedAt)) pickup = order;
      }
      const queued = state.orders.find(o => o.id === state.priority);
      const stops = live && !pending ? readyStops(state) : new Map();
      for (const target of targets) {
        const order = stops.get(Number(target.dataset.region) - 1);
        const marker = map.querySelector(`[data-destination="${target.dataset.region}"]`);
        target.hidden = stops.size < 2 || !order || !marker;
        if (target.hidden) {
          delete target.dataset.order;
          continue;
        }
        const { e, f } = marker.transform.baseVal.getItem(0).matrix;
        const { width, height } = marker.ownerSVGElement.viewBox.baseVal;
        target.style.left = `${100 * e / width}%`;
        target.style.top = `${100 * f / height}%`;
        target.dataset.order = order.id;
        const remaining = order.promise - state.minute;
        const urgency = remaining > 0 ? local(`${remaining} min left`, `${remaining}분 남음`) : remaining < 0 ?
          local(`${-remaining} min past`, `${-remaining}분 지남`) : local('Due now', '약속 시각');
        const trip = E.estimateTravel(state, order);
        target.querySelector('.ops-urgency').textContent = urgency;
        target.querySelector('.ops-trip').textContent = local(`Est. ${trip} min`, `예상 ${trip}분`);
        target.classList.toggle('overdue', remaining < 0);
        target.title = local(`Prioritize ${order.id} to #${order.region + 1}, ${urgency}, estimated ${trip} min trip`,
          `${order.region + 1}번 ${order.id} 먼저 배달, ${urgency}, 예상 이동 ${trip}분`);
        target.setAttribute('aria-label', target.title);
        target.setAttribute('aria-pressed', order === queued);
      }
      if ((targets.includes(focused) || focused === shop) && focused.hidden && live && !pending) {
        (targets.find(n => !n.hidden) ?? document.getElementById('play'))?.focus({ preventScroll: true });
      }
      const messages = [];
      const latest = calls.at(-1)?.rider;
      if (latest) {
        const delay = latest.job === null ? Math.max(0, latest.openAt - state.minute) : 0;
        messages.push(delay ? local(`${latest.id} joins in ${delay} min`, `${latest.id} ${delay}분 후 합류`) :
          local(`${latest.id} on shift`, `${latest.id} 근무 중`));
      }
      if (queued) messages.push(local(`${queued.id} next → #${queued.region + 1}`, `다음 픽업 ${queued.id} → ${queued.region + 1}번`));
      else if (pickup) messages.push(local(`${pickup.rider} picked up ${pickup.id} → #${pickup.region + 1}`,
        `${pickup.rider} ${pickup.id} 픽업 → ${pickup.region + 1}번`));
      const notice = live ? messages.join(' · ') : '';
      route_hint.hidden = stops.size < 2 || (!route_pending && Boolean(notice));
      route_hint.classList.toggle('route-paused', route_pending);
      const hint = route_pending ? local('Choose a stop · ▶ Keep order', '목적지 선택 · ▶ 순서 유지') :
        local('Choose next stop', '다음 목적지 선택');
      if (route_hint.textContent !== hint) route_hint.textContent = hint;
      status.hidden = !notice;
      if (status.textContent !== notice) status.textContent = notice;
      const destination = queued ?? pickup;
      if (live && destination) map.dataset.opsDestination = destination.region + 1;
      else delete map.dataset.opsDestination;
    }

    return { afterStep, render, keep: keepChoice, suspendResume: () => { was_running = false; } };
  }

  window.RushOpsChoice = { mount };
})();
