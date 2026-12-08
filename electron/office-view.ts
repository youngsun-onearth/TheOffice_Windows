import { sameFields } from './office-store';
import type { ConversationPatch, Member, Message, Snapshot } from './types';

function summarize({ messages, handoff, previousHandoff, ...member }: Member): Member {
  return {
    ...member,
    messages: [],
    ...(handoff && { handoff: { ...handoff, text: '' } }),
    ...(previousHandoff && { previousHandoff: { ...previousHandoff, text: '' } }),
  };
}

export function officeView(snapshot: Snapshot): Snapshot {
  const state = snapshot.state;
  return { ...snapshot, state: { ...state, members: state.members.map(summarize), archives: state.archives.map(summarize) } };
}

// There is one chat pane in the window. Other views can request records on demand.
export class ConversationFeed {
  private current?: { memberId: string; token: number; messages: Message[]; revision: number };

  clear() {
    this.current = undefined;
  }

  close(token: number) {
    if (this.current?.token === token) this.clear();
  }

  open(memberId: string, token: number, messages: Message[]) {
    this.current = { memberId, token, messages: messages.map(message => ({ ...message })), revision: 0 };
    return messages;
  }

  update(read: (id: string) => Message[], updatedIds?: ReadonlySet<string>): ConversationPatch | undefined {
    const feed = this.current;
    if (!feed || (updatedIds && !updatedIds.has(feed.memberId))) return;
    const messages = read(feed.memberId);
    const entries: ConversationPatch['entries'] = [];
    messages.forEach((message, index) => {
      const previous = feed.messages[index];
      if (previous && sameFields(previous, message)) return;
      feed.messages[index] = { ...message };
      entries.push({ index, message });
    });
    if (!entries.length && feed.messages.length === messages.length) return;
    feed.messages.length = messages.length;
    return { token: feed.token, revision: ++feed.revision, length: messages.length, entries };
  }
}
