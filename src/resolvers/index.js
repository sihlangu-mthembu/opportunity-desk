import Resolver from '@forge/resolver';

const resolver = new Resolver();

// Placeholder until the discovery engine is wired in.
resolver.define('ping', () => ({ ok: true, at: new Date().toISOString() }));

export const handler = resolver.getDefinitions();
