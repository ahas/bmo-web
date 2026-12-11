import { senderLinks, userPictures, usersSenders } from "./account-service";
import { agentNumbers, type AgentNumbers } from "./agent-numbers";
import { untitled } from "./archive";
import { avatarRows, pictureAddress } from "./avatars";
import { partnerIn, roomLines, type RoomLine } from "./room-pairs";

import type { AvatarRef, KeptPicture, WornPicture } from "#shared/types";

// The one place the console answers the pictures it shows (docs/web.md, 「Profile photos」), by two rules and nothing
// else. A chat agent wears the picture set for it in the console, answered by the agent's name. A person who is a
// console user wears the photo they registered, kept by the account service, under every number they hold; anyone
// else wears the picture their chat service handed in. No picture stands in for another: a room's picture is never a
// face, a number an agent speaks under wears no chat service's picture, and a picture set in the console under a
// person's number is no person's face. Every screen reads the answer given here, so no screen decides a face for itself.

/** The face each numbered person of a console user wears, by their number: the picture the account registered with
 * the account service, worn by every number the account holds, or none (`null`) where it registered none, so no
 * picture a chat service handed in under one of its numbers stands as a console user's face. A console user is an
 * account that may sign in (docs/accounts.md, 「Users and senders」), found through a number the receiver keeps a
 * picture of or through the picture it registered; a number of anyone else is absent, and wears its own picture. */
export async function wornFaces(kept: readonly KeptPicture[]): Promise<ReadonlyMap<number, WornPicture | null>> {
  const registered = await userPictures().catch(() => []);
  const registeredHeld = await usersSenders(registered.map((picture) => picture.user)).catch(() => []);
  const numbers = new Set([
    ...kept.filter((picture) => picture.kind === "person").map((picture) => picture.id),
    ...registeredHeld.flatMap((holder) => holder.senders)
  ]);
  const links = numbers.size === 0 ? [] : await senderLinks([...numbers]).catch(() => []);
  const linked = new Map<number, number[]>();

  for (const link of links) {
    const account = Number(link.user);

    if (link.signsIn && Number.isSafeInteger(account)) linked.set(account, [...(linked.get(account) ?? []), link.sender]);
  }

  const pictures = new Map(registered.map((picture) => [picture.user, picture.setAt]));
  const accounts = [...linked.keys()];

  if (accounts.length === 0) return new Map();

  const faces = new Map<number, WornPicture | null>();
  const held = await usersSenders(accounts).catch(() => []);

  for (const account of accounts) {
    const setAt = pictures.get(account);
    const every = new Set([...(held.find((holder) => holder.user === account)?.senders ?? []), ...(linked.get(account) ?? [])]);
    const worn = setAt === undefined ? null : { account, setAt, number: Math.min(...every) };

    for (const number of every) faces.set(number, worn);
  }

  return faces;
}

// Every number a chat agent's words stand under, none where the agency was never read.
async function readAgentNumbers(): Promise<readonly AgentNumbers[]> {
  return await agentNumbers().catch(() => []);
}

/** Every picture the console can show the reader as a room or a person: a room's own, a console user's registered
 * photo under each of their numbers, any other person's chat service picture, and the one-to-ones among `rooms`
 * wearing the face of the person they are with, whom the reader's own numbers (`own`) tell apart from the reader. A
 * room's picture set in the console stands above any of that; a number a chat agent speaks under, and a picture the
 * console set under a person's number, stand in none of it. */
export async function avatarFaces(rooms: ReadonlySet<number>, own: ReadonlySet<number> = new Set()): Promise<AvatarRef[]> {
  const kept = await avatarRows();
  const [faces, agents] = await Promise.all([wornFaces(kept), readAgentNumbers()]);
  const spoken = new Set(agents.flatMap((agent) => agent.numbers));
  const refs = new Map<string, AvatarRef>();

  for (const picture of kept) {
    if (picture.kind === "person" && (faces.has(picture.id) || spoken.has(picture.id) || picture.set)) continue;

    refs.set(`${picture.kind}:${picture.id}`, { kind: picture.kind, id: picture.id, url: pictureAddress(picture.kind, picture.id, picture.takenAt) });
  }

  for (const [number, worn] of faces) {
    if (worn !== null) refs.set(`person:${number}`, { kind: "person", id: number, url: pictureAddress("person", worn.number, worn.setAt) });
  }

  const chosen = new Set(kept.filter((picture) => picture.kind === "room" && picture.set).map((picture) => picture.id));
  const lines = rooms.size === 0 ? [] : (await roomLines()).filter((line) => rooms.has(line.id));

  // An agent's private room stands as its agent: only a picture set for it in the console is answered, ahead of the face
  // of the agent, never its chat service's.
  for (const line of lines) {
    if (line.privateOf !== null && !chosen.has(line.id)) refs.delete(`room:${line.id}`);
  }

  for (const [number, worn] of oneToOnes(lines, faces, own, spoken, refs, chosen)) {
    if (worn === null) refs.delete(`room:${number}`);
    else refs.set(`room:${number}`, { kind: "room", id: number, url: worn });
  }

  return [...refs.values()];
}

/** The picture each chat agent wears, by its name: the newest set in the console under a number its words stand under
 * that is its own alone, no other agent's and no console user's, whose numbers wear that user's photo; none where no
 * such picture stands, so the agent stands as its letter. A chat service's picture, a room's and a person's are never
 * an agent's face. */
export async function agentPictures(): Promise<ReadonlyMap<string, KeptPicture | null>> {
  const agents = await readAgentNumbers();

  if (agents.length === 0) return new Map();

  const kept = await avatarRows();
  const faces = await wornFaces(kept);

  return chosenPictures(kept, agents, new Set(faces.keys()));
}

/** The picture each agent wears out of what the receiver keeps, given the numbers of console users. */
export function chosenPictures(
  kept: readonly KeptPicture[],
  agents: readonly AgentNumbers[],
  users: ReadonlySet<number>
): ReadonlyMap<string, KeptPicture | null> {
  const holders = new Map<number, number>();

  for (const number of agents.flatMap((agent) => agent.numbers)) holders.set(number, (holders.get(number) ?? 0) + 1);

  const chosen = new Map<string, KeptPicture | null>();

  for (const agent of agents) {
    const own = new Set(agent.numbers.filter((number) => holders.get(number) === 1 && !users.has(number)));
    const set = kept.filter((picture) => picture.kind === "person" && picture.set && own.has(picture.id));

    chosen.set(agent.name, set.sort((one, other) => other.takenAt - one.takenAt || one.id - other.id)[0] ?? null);
  }

  return chosen;
}

// The one-to-ones among the readable rooms, each with the face it wears (`null` for none), in the order a room takes its
// picture (docs/web.md, 「Profile photos」): the picture set for the room in the console, then the face of the person it
// is with, then its chat service's own picture, which a room not named here keeps. A room set in the console is not
// named here at all. A private room stands as the agent that answers it and keeps its own picture (docs/web.md, 「An
// agent's private room stands as its agent」), whoever's it is, and a room with a title of its own is a group unless the
// receiver names the two people it is between.
//   - A room the console names from a console user, with no title of its own and standing under a number of an account,
//     wears the photo that account registered or none, never the picture its chat service gave the room.
//   - A room the receiver says is between two people wears the face of the one the reader does not hold: the console
//     user's registered photo, or the picture a chat service handed in for anyone else, `person` in `refs`. A person
//     who has none leaves the room as it stands, except a console user who registered none, who leaves it with none.
//     A person a chat agent speaks under is no face, and the room stays as it stands.
// Where the reader holds neither person, or both, no one is the other and the room stays as it stands.
function oneToOnes(
  readable: readonly RoomLine[],
  faces: ReadonlyMap<number, WornPicture | null>,
  own: ReadonlySet<number>,
  spoken: ReadonlySet<number>,
  refs: ReadonlyMap<string, AvatarRef>,
  chosen: ReadonlySet<number>
): ReadonlyMap<number, string | null> {
  const worn = new Map<number, string | null>();
  const lines = readable.filter((line) => !line.private && !chosen.has(line.id));
  const byNumber = new Map<number, RoomLine>(lines.map((line) => [line.id, line]));

  for (const [number, face] of faces) {
    const line = byNumber.get(number);

    if (line !== undefined && untitled(line.title)) worn.set(number, face === null ? null : pictureAddress("person", face.number, face.setAt));
  }

  for (const line of lines) {
    if (worn.has(line.id) || line.pair === null) continue;

    const partner = partnerIn(line.pair, own);

    if (partner === null || spoken.has(partner)) continue;

    const face = refs.get(`person:${partner}`);

    if (face !== undefined) worn.set(line.id, face.url);
    else if (faces.has(partner)) worn.set(line.id, null);
  }

  return worn;
}
