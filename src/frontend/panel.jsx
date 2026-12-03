// Issue panel: shows the pilot's suggested fix and lets a person approve or reject it.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Inline, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, TextArea, Label } from '@forge/react';
import { invoke } from '@forge/bridge';

const Panel = () => {
  const [state, setState] = useState(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { invoke('getSuggestion').then(setState); }, []);

  if (state === undefined) return <Spinner />;
  const s = state.suggestion;
  if (!s) return <Text>No Opportunity Desk pilot covers this request.</Text>;

  const act = async (decision, send) => {
    setBusy(true);
    const res = await invoke('decide', { decision, note, send });
    setState({ ...state, suggestion: res && !res.error ? res : s });
    setBusy(false);
  };

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance="discovery">Shadow pilot</Lozenge>
        <Text>{s.label}</Text>
      </Inline>
      <Text><Strong>Suggested fix</Strong> (from {s.similarKey}, the most similar resolved request):</Text>
      <SectionMessage appearance="information"><Text>{s.suggestion}</Text></SectionMessage>
      {s.status === 'pending' ? (
        <Stack space="space.100">
          <Label labelFor="note">Note (optional, helps improve the pilot)</Label>
          <TextArea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why was it wrong, or what did you change?" />
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={() => act('approve', true)}>Approve and send to requester</Button>
            <Button isDisabled={busy} onClick={() => act('approve', false)}>Correct, but I'll reply myself</Button>
            <Button appearance="subtle" isDisabled={busy} onClick={() => act('reject', false)}>Reject</Button>
          </Inline>
          <Text>Nothing has been sent to the requester. Your decision is counted in the pilot results.</Text>
        </Stack>
      ) : (
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={s.status === 'approved' ? 'success' : 'removed'}>{s.status}</Lozenge>
          <Text>{s.sent ? 'Sent to the requester.' : ''} {s.note ? `Note: ${s.note}` : ''}</Text>
        </Inline>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><Panel /></React.StrictMode>);
