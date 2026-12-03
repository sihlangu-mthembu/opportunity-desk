// Opportunity Desk: the Jira page a consultant or service-desk lead works from.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Heading, HorizontalBarChart, Inline, Lozenge, Modal, ModalBody, ModalFooter,
  ModalHeader, ModalTitle, ModalTransition, HorizontalStackBarChart, SectionMessage, Select, Spinner, Stack, Strong, Tab, TabList, TabPanel,
  Tabs, Text, Textfield, Label, Link, List, ListItem, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STAGE_NAMES, STAGE_ADVICE } from '../engine/stages.js';

const REC = {
  automate: { text: 'Automate', appearance: 'success' },
  assist: { text: 'AI drafts, person approves', appearance: 'information' },
  improve: { text: 'Fix the form first', appearance: 'warning' },
  human: { text: 'Keep with people', appearance: 'neutral' },
};

const rand = (n) => `R ${Math.round(n).toLocaleString('en-ZA')}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const hrs = (x) => (x == null ? 'n/a' : x < 1 ? `${Math.round(x * 60)} min` : x < 48 ? `${x} h` : `${Math.round(x / 24)} days`);

const tile = xcss({ padding: 'space.200', borderRadius: 'border.radius.200', backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid' });

const pad = xcss({ padding: 'space.200' });

const Tile = ({ label, value }) => (
  <Box xcss={tile}>
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading as="h2">{value}</Heading>
    </Stack>
  </Box>
);

const Actions = ({ o, pilots, onPilot }) => {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const running = (pilots || []).some((p) => p.id === o.id && p.status === 'running');
  const call = async (name) => {
    setBusy(name);
    const res = await invoke(name, { id: o.id });
    setBusy(null);
    if (res && res.error) setMsg({ appearance: 'error', text: res.error });
    else if (name === 'writeBusinessCase') setMsg({ appearance: 'success', text: `Business case written in Confluence: ${res.title}`, url: res.url });
    else { setMsg({ appearance: 'success', text: 'Shadow pilot started. New matching requests will get a suggested fix for a person to approve.' }); onPilot(); }
  };
  return (
    <Stack space="space.100">
      <Inline space="space.100">
        <Button appearance="primary" isDisabled={!!busy} onClick={() => call('writeBusinessCase')}>
          {busy === 'writeBusinessCase' ? 'Writing…' : 'Write business case in Confluence'}
        </Button>
        {o.recommendation === 'automate' || o.recommendation === 'assist' ? (
          <Button isDisabled={!!busy || running} onClick={() => call('startPilot')}>
            {running ? 'Pilot running' : busy === 'startPilot' ? 'Starting…' : 'Start shadow pilot'}
          </Button>
        ) : null}
      </Inline>
      {msg ? (
        <SectionMessage appearance={msg.appearance}>
          <Text>{msg.text}</Text>
          {msg.url ? <Link href={msg.url} openNewTab>Open the page</Link> : null}
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

const Detail = ({ o, pilots, onPilot, onClose }) => (
  <Modal onClose={onClose} width="large">
    <ModalHeader><ModalTitle>{o.label}</ModalTitle></ModalHeader>
    <ModalBody>
      <Stack space="space.200">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={REC[o.recommendation].appearance} isBold>{REC[o.recommendation].text}</Lozenge>
          {o.riskFlags.map((f) => <Lozenge key={f} appearance="danger">{f}</Lozenge>)}
        </Inline>
        <Text>
          {o.perMonth} requests a month, each needing about {o.avgTouches} touches. That is {o.hoursPerMonth} hours of
          handling a month. Automating as recommended would save about {o.hoursSavedPerMonth} hours, worth {rand(o.valuePerMonth)} a month.
        </Text>
        {o.bottleneck ? (
          <Stack space="space.100">
            <Strong>Where the time goes</Strong>
            <DynamicTable
              head={{ cells: [{ key: 's', content: 'Stage' }, { key: 'h', content: 'Average per request' }, { key: 'p', content: 'Share of the time' }] }}
              rows={Object.keys(STAGE_NAMES).filter((k) => o.timeIn[k] > 0).map((k) => ({ key: k, cells: [
                { key: 's', content: STAGE_NAMES[k] }, { key: 'h', content: hrs(o.timeIn[k]) }, { key: 'p', content: pct(o.timeShare[k]) }] }))}
            />
            <SectionMessage appearance="discovery"><Text>{STAGE_ADVICE[o.bottleneck]}</Text></SectionMessage>
          </Stack>
        ) : null}
        <DynamicTable
          head={{ cells: [{ key: 'm', content: 'Measure' }, { key: 'v', content: 'Value' }, { key: 'w', content: 'What it tells you' }] }}
          rows={[
            ['Median time to resolve', hrs(o.medianCycleHours), 'How long requesters wait today'],
            ['Slowest 10% take', hrs(o.p90CycleHours), 'The tail that frustrates people'],
            ['Came through a structured form', pct(o.templatedShare), 'Higher means the inputs are machine-readable'],
            ['Resolved the same way', pct(o.resolutionConsistency), 'Higher means the fix follows a rule'],
            ['Escalated to second line', pct(o.escalationRate), 'Higher means it needs specialist judgement'],
            ['Requester asked for more information', pct(o.waitRate), 'Higher means the form is missing questions'],
            ['Reopened after resolution', pct(o.reopenRate), 'Higher means the first fix often fails'],
            ['Feasibility score', pct(o.feasibility), 'Weighted: form 35%, same fix 30%, no escalation 20%, steady effort 15%'],
            ['Risk score', pct(o.risk), o.riskFlags.join(', ') || 'No sensitive data found'],
          ].map(([m, v, w]) => ({ key: m, cells: [{ key: 'm', content: m }, { key: 'v', content: v }, { key: 'w', content: w }] }))}
        />
        <Stack space="space.050">
          <Strong>Recent examples</Strong>
          <List type="unordered">
            {o.examples.map((e) => <ListItem key={e.key}><Text>{e.key}: {e.summary}</Text></ListItem>)}
          </List>
        </Stack>
        {o.topResolution ? <Text>Most common fix: "{o.topResolution}"</Text> : null}
        <Actions o={o} pilots={pilots} onPilot={onPilot} />
      </Stack>
    </ModalBody>
    <ModalFooter><Button onClick={onClose}>Close</Button></ModalFooter>
  </Modal>
);

const Deliverables = () => {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const call = async (name) => {
    setBusy(name);
    const res = await invoke(name);
    setBusy(null);
    setMsg(res && res.error ? { appearance: 'error', text: res.error } : { appearance: 'success', text: `Written in Confluence: ${res.title}`, url: res.url });
  };
  return (
    <Stack space="space.100">
      <Inline space="space.100">
        <Button isDisabled={!!busy} onClick={() => call('writeRoadmap')}>{busy === 'writeRoadmap' ? 'Writing…' : 'Write 12-week automation roadmap'}</Button>
        <Button isDisabled={!!busy} onClick={() => call('writeRegister')}>{busy === 'writeRegister' ? 'Writing…' : 'Write AI governance register'}</Button>
      </Inline>
      {msg ? (
        <SectionMessage appearance={msg.appearance}>
          <Text>{msg.text}</Text>
          {msg.url ? <Link href={msg.url} openNewTab>Open the page</Link> : null}
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

const Opportunities = ({ data, running, onRun, onOpen }) => {
  if (!data) {
    return (
      <SectionMessage title="No discovery yet" appearance="information">
        <Text>Run a discovery to read your service desks' recent history and find the work worth automating.</Text>
        <Button appearance="primary" onClick={onRun} isDisabled={running}>Run discovery</Button>
      </SectionMessage>
    );
  }
  const { totals, opportunities, settings } = data;
  const chart = opportunities.filter((o) => o.hoursSavedPerMonth > 0).slice(0, 8)
    .map((o) => ({ kind: o.label.length > 48 ? `${o.label.slice(0, 46)}…` : o.label, hours: o.hoursSavedPerMonth, rec: REC[o.recommendation].text }));
  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Text>
          {totals.requests} requests from {settings.projects.join(', ')} over the last {totals.days} days. Updated {new Date(data.at).toLocaleString('en-ZA')}.
        </Text>
        <Button appearance="primary" onClick={onRun} isDisabled={running}>{running ? 'Running…' : 'Run discovery again'}</Button>
      </Inline>
      <Inline space="space.200" shouldWrap>
        <Tile label="Hours a month spent on these requests" value={`${totals.hoursPerMonth} h`} />
        <Tile label="Hours a month automation could save" value={`${totals.hoursSavedPerMonth} h`} />
        <Tile label="Value of that time" value={`${rand(totals.valuePerMonth)} / month`} />
      </Inline>
      <Deliverables />
      {chart.length ? (
        <HorizontalBarChart data={chart} xAccessor="hours" yAccessor="kind" colorAccessor="rec"
          title="Hours saved a month, by kind of work" height={340} hideMenu />
      ) : null}
      {opportunities.some((o) => o.bottleneck) ? (
        <HorizontalStackBarChart
          data={opportunities.slice(0, 8).flatMap((o) => Object.keys(STAGE_NAMES).map((k) => ({
            kind: o.label.length > 48 ? `${o.label.slice(0, 46)}…` : o.label, stage: STAGE_NAMES[k], hours: o.timeIn[k] || 0 })))}
          xAccessor="hours" yAccessor="kind" colorAccessor="stage" height={340} hideMenu
          title="Where the time goes: average hours per request in each stage" />
      ) : null}
      <DynamicTable
        caption="Kinds of work, ranked by value adjusted for feasibility and risk"
        head={{ cells: ['Kind of work', 'Per month', 'Touches', 'Feasibility', 'Risk', 'Recommendation', 'Hours saved', 'Value / month', '']
          .map((c, i) => ({ key: String(i), content: c })) }}
        rows={opportunities.map((o) => ({
          key: o.id,
          cells: [
            { key: 'k', content: o.label },
            { key: 'v', content: o.perMonth },
            { key: 't', content: o.avgTouches },
            { key: 'f', content: pct(o.feasibility) },
            { key: 'r', content: o.riskFlags.length ? o.riskFlags.join(', ') : 'low' },
            { key: 'c', content: <Lozenge appearance={REC[o.recommendation].appearance}>{REC[o.recommendation].text}</Lozenge> },
            { key: 'h', content: o.hoursSavedPerMonth },
            { key: 'm', content: rand(o.valuePerMonth) },
            { key: 'd', content: <Button appearance="subtle" onClick={() => onOpen(o)}>Details</Button> },
          ],
        }))}
      />
    </Stack>
  );
};

const Pilots = ({ data, onRun, running }) => {
  const pilots = (data && data.pilots) || [];
  if (!pilots.length) {
    return <Text>No pilots yet. Open a kind of work on the Opportunities tab and start a shadow pilot.</Text>;
  }
  const cmp = (label, before, after, fmt) => ({ key: label, cells: [
    { key: 'a', content: label }, { key: 'b', content: before == null ? 'n/a' : fmt(before) }, { key: 'c', content: after == null ? 'not enough yet' : fmt(after) }] });
  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Text>Results count only requests where a person approved or rejected the suggestion. Figures update when discovery runs.</Text>
        <Button onClick={onRun} isDisabled={running}>{running ? 'Updating…' : 'Update results'}</Button>
      </Inline>
      {pilots.map((p) => (
        <Stack key={p.id} space="space.150">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h3">{p.label}</Heading>
            <Lozenge appearance={p.status === 'running' ? 'inprogress' : 'default'}>{p.status}</Lozenge>
          </Inline>
          <Inline space="space.200" shouldWrap>
            <Tile label="Suggestions made" value={String(p.suggestions)} />
            <Tile label="Approved by a person" value={p.approvalRate == null ? 'n/a' : pct(p.approvalRate)} />
            <Tile label="Time to a suggested fix" value={p.medianMinutesToSuggestion == null ? 'n/a' : `${p.medianMinutesToSuggestion} min`} />
            <Tile label="Waiting for a decision" value={String(p.pending)} />
          </Inline>
          <DynamicTable
            head={{ cells: [{ key: 'a', content: 'Measure' }, { key: 'b', content: 'Before the pilot' }, { key: 'c', content: 'Approved suggestions' }] }}
            rows={[
              cmp('Median time to resolve', p.before.medianCycleHours, p.after.medianCycleHours, hrs),
              cmp('Touches per request', p.before.avgTouches, p.after.avgTouches, (x) => String(x)),
              cmp('Reopened after resolution', p.before.reopenRate, p.after.reopenRate, pct),
            ]}
          />
          {p.rejectionNotes.length ? <Text>Recent rejection notes: {p.rejectionNotes.join(' | ')}</Text> : null}
        </Stack>
      ))}
    </Stack>
  );
};

const Settings = ({ onSaved }) => {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { invoke('getSettings').then(setS); }, []);
  if (!s) return <Spinner />;
  const set = (patch) => setS({ ...s, settings: { ...s.settings, ...patch } });
  const opts = s.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }));
  return (
    <Stack space="space.200">
      <Text>These assumptions drive every hour and rand figure. Change them to match your organisation, then run discovery again.</Text>
      <Label labelFor="projects">Service desks to analyse</Label>
      <Select id="projects" isMulti options={opts}
        value={opts.filter((o) => s.settings.projects.includes(o.value))}
        onChange={(v) => set({ projects: (v || []).map((x) => x.value) })} />
      <Label labelFor="days">Days of history</Label>
      <Textfield id="days" type="number" value={String(s.settings.days)} onChange={(e) => set({ days: e.target.value })} />
      <Label labelFor="mpt">Minutes of handling per touch</Label>
      <Textfield id="mpt" type="number" value={String(s.settings.minutesPerTouch)} onChange={(e) => set({ minutesPerTouch: e.target.value })} />
      <Label labelFor="cost">Cost of a service-desk hour (rand)</Label>
      <Textfield id="cost" type="number" value={String(s.settings.hourlyCostZar)} onChange={(e) => set({ hourlyCostZar: e.target.value })} />
      <Button appearance="primary" isDisabled={saving}
        onClick={async () => { setSaving(true); await invoke('saveSettings', s.settings); setSaving(false); onSaved(); }}>
        Save assumptions
      </Button>
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(undefined);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => { invoke('getDiscovery').then(setData); }, []);

  const run = async () => {
    setRunning(true);
    setError(null);
    const res = await invoke('runDiscovery');
    if (res && res.error) setError(res.error); else setData(res);
    setRunning(false);
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading as="h1">Opportunity Desk</Heading>
        <Text>Find the repeated requests worth automating, what they cost today, and how to automate each one safely.</Text>
      </Stack>
      {error ? <SectionMessage appearance="error" title="Discovery failed"><Text>{error}</Text></SectionMessage> : null}
      <Tabs id="main">
        <TabList>
          <Tab>Opportunities</Tab>
          <Tab>Pilots</Tab>
          <Tab>Assumptions</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={pad}>
            {data === undefined ? <Spinner /> : <Opportunities data={data} running={running} onRun={run} onOpen={setOpen} />}
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={pad}><Pilots data={data} onRun={run} running={running} /></Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={pad}><Settings onSaved={run} /></Box>
        </TabPanel>
      </Tabs>
      <ModalTransition>{open ? <Detail o={open} pilots={data && data.pilots} onPilot={run} onClose={() => setOpen(null)} /> : null}</ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
