// «Настройки»: me, the people of the studio and the keys of their programs.
import { html, raw } from "tracker/base";
import { api, isOwner, state, token } from "tracker/api";
import { secure, signOut } from "tracker/account";

export const aboutMe = () => html`<section class="panelbox"><h3>Я</h3><p>${state.start.me.name} · ${{ owner: "владелец",
  member: "участник", tester: "тестировщик" }[state.start.me.role]}</p>
    <div class="inline"><a class="primary" href="#/account">Мой вход и карточка</a>
      ${state.start.me.rights?.length > 2 ? html`<a class="ghost" href="#/admin">Управление студией</a>` : ""}</div>
    <button type="button" class="ghost" data-act="logout">Выйти на этом устройстве</button>
    <button type="button" class="ghost" data-act="logout-all">Выйти везде</button></section>`;

export const peopleBlock = () => isOwner() ? html`<section class="panelbox"><h3>Люди</h3><p class="muted">Новый человек появляется сам,
  когда впервые попросит у Мурки код входа.</p>
      <table class="table"><thead><tr><th>Имя</th><th>Роль</th><th>Доступ</th></tr></thead><tbody>${state.start.people.map(person =>
        html`<tr><td>${person.name}
      <span class="muted">${person.id}</span></td><td><select data-person-role="${person.id}" aria-label="Роль ${person.name}">
      ${[["owner", "владелец"], ["member", "участник"], ["tester", "тестировщик"], ["guest", "гость"]].map(([role,
        name]) => html`<option value="${role}" ${role === person.role ? raw("selected") : ""}>
      ${name}</option>`)}</select></td><td><label><input type="checkbox" data-person-active="${person.id}" ${person.active ? raw("checked")
        : ""}> есть</label></td></tr>`)}
      </tbody></table></section>` : "";

export const agentKeyBlock = () => isOwner() ? html`<section class="panelbox"><h3>Ключ для агентов</h3><p class="muted">Нужен один на
  каждый ПК, где работают Claude и Codex. Ключ покажется один раз: сохрани его в файл
      <code>Tools/Tracker/.env</code>. В git он не попадает.</p><form data-form="agent-key" class="inline"><input name="label" required
        placeholder="Какой это ПК" aria-label="Какой это ПК">
      <button class="ghost">Создать ключ</button></form><div id="agentKey"></div></section>` : "";

export const STAFF_ACTIONS = {
  logout: () => signOut(),
  async "logout-all"() {
    await api("logout_everywhere");
    token.clear();
    location.reload();
  },
};

export const STAFF_FORMS = {
  async "agent-key"(form) {
    const { key } = await secure("agent_key", { label: form.elements.label.value });
    document.getElementById("agentKey").innerHTML = html`<pre>TRACKER_URL=${state.config.api}\nTRACKER_KEY=${key}</pre><p
      class="muted">Скопируй эти две строки в Tools/Tracker/.env. Второй раз ключ не покажется.</p>`.text;
  },
};
