// What an open page knows about things of the board besides their fields: how an activity goes, how far a wheel has turned, which side of a
// card this person looks at. The drawing asks here. Only a page fills it: on the service it is always empty, so nothing of one person can
// come to another.
const states = new Map();

export const liveState = id => states.get(id);
export const setLiveState = (id, state) => (state === undefined ? states.delete(id) : states.set(id, state));
export const forgetLiveStates = () => states.clear();
