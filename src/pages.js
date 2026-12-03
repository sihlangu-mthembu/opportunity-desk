// Writes the automation roadmap and the governance register to Confluence.
import { createPage } from './businessCase.js';
import { roadmapBody, registerBody } from './engine/pages.js';

const stamp = () => `${new Date().toISOString().slice(0, 10)} ${new Date().toISOString().slice(11, 16)}`;

export async function writeRoadmap(d) {
  return createPage(['ITO', 'ITS', 'HR'], `AI automation roadmap (${stamp()})`, roadmapBody(d));
}

export async function writeRegister(d) {
  return createPage(['ITO', 'ITS', 'HR'], `AI risk and governance register (${stamp()})`, registerBody(d));
}
