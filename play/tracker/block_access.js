// Block «access» of the page: who may come in and see what. The server's part: Tools/Tracker/core/block_access.mjs.
import { changed } from "tracker/hooks";
import { api, attempt, state } from "tracker/api";
import { aboutMe, agentKeyBlock, STAFF_ACTIONS, STAFF_FORMS, peopleBlock } from "tracker/staff";
import { ACCESS_ACTIONS, ACCESS_FORMS, THING_ACTIONS, accessLine, loadMembers, membersView, thingButton } from "tracker/project_access";
import { ACCOUNT_ACTIONS, ACCOUNT_FORMS, accountView, keepReading, loadAccount, secure } from "tracker/account";
import { PEOPLE_ACTIONS, PEOPLE_FORMS, adminView, loadAdmin, loadPeople, peopleView } from "tracker/account_people";
import { LINK_ACTIONS, listenShared, loadShared, sharedPage } from "tracker/access_links";
import { REQUEST_ACTIONS, askInstead, countOfRequests, loadRequests, requestsView } from "tracker/access_requests";
import { DIVISION_ACTIONS, TEAM_ACTIONS, TEAM_FORMS, divisionsView, loadDivisions, loadTeam, openTeamInvite,
  teamView } from "tracker/teams";
import { STUDIO_ACTIONS, STUDIO_FORMS } from "tracker/studio_page";
import { KEEP_ACTIONS, KEEP_FORMS } from "tracker/studio_keep";
import { ALLOW_ACTIONS, PROGRAM_ACTIONS, PROGRAM_FORMS, allowView, loadAllow, loadMyPrograms, myPrograms } from "tracker/programs";
import { MY_ACCESS_ACTIONS, beginWatch, chooseLock, loadMyAccess, safetyBoxes, spaceBar } from "tracker/my_access";
import { putMarks } from "tracker/access_kit";
import { LOOK_ACTIONS, showStrips, wearLook } from "tracker/studio_look";

const loadMine = async ({ filter }) => {
  const [account, more, programs] = await Promise.all([loadAccount(), loadMyAccess(), filter.part === "programs" ? loadMyPrograms()
    : null]);
  return { ...account, ...more, programs };
};

const viewMine = (extra, { filter }) => accountView(extra, filter.part, { boxes: safetyBoxes(extra), parts: extra.card
  ? [["programs", "settings", "Программы", extra.programs && myPrograms(extra.programs)]] : [] });

const showShared = (shared, root) => listenShared(root.querySelector(".shared").parentElement, shared);

// The place a notice about people leads to: `S-<what>:<which>` in its address.
const NOTICE_PLACES = { project: id => `#/project/${encodeURIComponent(id)}/overview`, team: id => `#/team/${encodeURIComponent(id)}`,
  access: () => "#/requests",
  app: () => "#/account?part=programs", people: () => "#/admin?part=people" };

export default {
  pages: {
    account: { title: "Мой вход", forGuests: true, load: loadMine, view: viewMine },
    people: { title: "Люди", load: ({ filter }) => loadPeople(filter), view: (extra, { filter }) => peopleView(extra, filter) },
    admin: { title: "Управление", load: ({ filter }) => loadAdmin(filter), view: (extra, { filter }) => adminView(extra, filter) },
    members: { title: "Кто видит проект", load: loadMembers, view: membersView },
    requests: { title: "Просьбы", load: loadRequests, view: requestsView },
    team: { title: "Группа", name: extra => extra && `${extra.team.icon} ${extra.team.name}`.trim(), load: loadTeam, view: teamView },
    "team-invite": { title: "Приглашение в группу", load: openTeamInvite, view: () => "" },
    divisions: { title: "Отделы", load: loadDivisions, view: divisionsView },
    allow: { title: "Вход программы", load: loadAllow, view: allowView },
    shared: { title: "Просмотр по ссылке", forGuests: true, load: loadShared, view: sharedPage, outside: sharedPage, ready: showShared },
  },
  menu: [
    { order: 35, hash: "#/people", icon: "people", title: "Люди", count: countOfRequests, isHot: true,
      isOn: base => /^#\/(people|team|divisions|requests)\b/.test(base) },
    { group: "guest", order: 90, hash: "#/account", icon: "lock", title: "Мой вход", forGuests: true },
  ],
  cardDrawn: layer => keepReading(layer),
  topbar: [{ order: 5, view: spaceBar }],
  aboutProject: [{ order: 10, view: ({ project }) => accessLine(project) }],
  aboutThing: [{ order: 10, view: (kind, thing) => thingButton(kind, thing) }],
  failed: [{ order: 10, view: askInstead }],
  settings: [
    { order: 10, view: () => aboutMe() },
    { order: 30, view: () => peopleBlock() },
    { order: 40, view: () => agentKeyBlock() },
  ],
  actions: { ...ACCESS_ACTIONS, ...THING_ACTIONS, ...LINK_ACTIONS, ...REQUEST_ACTIONS, ...TEAM_ACTIONS, ...DIVISION_ACTIONS,
    ...STUDIO_ACTIONS, ...KEEP_ACTIONS, ...PROGRAM_ACTIONS,
    ...ALLOW_ACTIONS, ...MY_ACCESS_ACTIONS, ...LOOK_ACTIONS, ...STAFF_ACTIONS, ...ACCOUNT_ACTIONS, ...PEOPLE_ACTIONS },
  forms: { ...ACCESS_FORMS, ...TEAM_FORMS, ...STUDIO_FORMS, ...KEEP_FORMS, ...PROGRAM_FORMS, ...STAFF_FORMS, ...ACCOUNT_FORMS,
    ...PEOPLE_FORMS },
  // A view the project's leader left out is not offered; the one that is open stays, so an old link still works.
  hidesTab(name, { project, view }) {
    const shownTabs = state.start.studio.tabs[project];
    return !!shownTabs && name !== view && !shownTabs.includes(name);
  },
  noticePlace(item) {
    const [, what, which = ""] = item.match(/^S-([a-z]+)(?::(.*))?$/) || [];
    return NOTICE_PLACES[what]?.(which);
  },
  begin: beginWatch,
  drawn(root, isFirst) {
    // On a phone the chosen part of a long line of parts may stand past the edge.
    if (isFirst) {
      root.querySelectorAll("#content .chipbutton.on").forEach(link => link.scrollIntoView({ block: "nearest", inline: "center" }));
    }
    putMarks(root, isFirst);
    wearLook(root);
    showStrips(root);
  },
  change({ dataset, value, checked }) {
    if (dataset.personRole) {
      attempt(() => secure("person_set", { person: dataset.personRole, role: value })).then(changed);
    } else if (dataset.personActive) {
      attempt(() => api("person_set", { person: dataset.personActive, active: checked })).then(changed);
    } else if (dataset.lock !== undefined) {
      chooseLock(value);
    }
    return !!(dataset.personRole || dataset.personActive || dataset.lock !== undefined);
  },
};
