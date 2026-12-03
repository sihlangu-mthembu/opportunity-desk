import { setTimeout } from 'node:timers/promises';
import type { WebTriggerContext, WebTriggerRequest, WebTriggerResponse } from '@forge/api';

const buildOutput = (rnd: number): WebTriggerResponse => ({
  body: '{"hello": "world"}',
  headers: {
    'Content-Type': ['application/json'],
    'X-Request-Id': [`rnd-${rnd}`]
  },
  statusCode: 200,
  statusText: 'OK'
});

export async function run(_event: WebTriggerRequest, _context: WebTriggerContext): Promise<WebTriggerResponse> {
  await setTimeout(1000);
  return buildOutput(Math.random());
}
