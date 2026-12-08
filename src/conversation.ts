import { useEffect, useState } from 'react';
import { api, type Message } from './api';
import type { ConversationPatch } from '../electron/types';

let nextToken = 0;
const empty: Message[] = [];

function applyPatch(messages: Message[], patch: ConversationPatch) {
  const updated = messages.slice(0, patch.length);
  for (const { index, message } of patch.entries) updated[index] = message;
  return updated;
}

export function useConversation(memberId?: string) {
  const [loaded, setLoaded] = useState<{ memberId: string; messages: Message[] }>();
  useEffect(() => {
    if (!memberId) return;
    const token = ++nextToken;
    let live = true, initialReceived = false;
    const buffered: ConversationPatch[] = [];
    const unsubscribe = api.subscribeConversation(patch => {
      if (patch.token !== token || !live) return;
      if (!initialReceived) buffered.push(patch);
      else setLoaded(current => current?.memberId === memberId
        ? { memberId, messages: applyPatch(current.messages, patch) }
        : current);
    });
    void api.watchConversation(memberId, token).then(messages => {
      if (!live) return;
      for (const patch of buffered.sort((a, b) => a.revision - b.revision)) messages = applyPatch(messages, patch);
      initialReceived = true;
      setLoaded({ memberId, messages });
    }).catch(error => {
      if (live) console.error('대화 불러오기 오류:', error);
    });
    return () => {
      live = false;
      unsubscribe();
      void api.unwatchConversation(token).catch(() => {});
    };
  }, [memberId]);
  const ready = !!loaded && loaded.memberId === memberId;
  return { messages: ready ? loaded.messages : empty, ready };
}
