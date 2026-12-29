// Small parts that goals, portfolios and reports share: how it goes, how far it is, lists for the dialogs.
import { html } from "tracker/base";
import { state } from "tracker/api";
import { HEALTH_LABEL } from "tracker/views";

export const healthOptions = () => Object.entries(HEALTH_LABEL);

export const healthMark = health => health ? html`<span class="health h-${health}">${HEALTH_LABEL[health]}</span>` : "";

export const progressBar = (share, health = "") => html`<span class="progress h-${health}" role="img" aria-label="${share} %"><i style="width:${share}%"></i></span><b class="percent">${share} %</b>`;

export const activeProjects = () => state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]);

export const peoplePairs = () => [["", "Никто"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])];
