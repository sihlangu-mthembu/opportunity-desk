// Plain-language names and advice for each stage of a request's life.
export const STAGE_NAMES = {
  queue: 'Waiting in the queue',
  working: 'Being worked on',
  requester: 'Waiting for the requester',
  approval: 'Waiting for approval',
  specialist: 'With a specialist',
};

export const STAGE_ADVICE = {
  queue: 'Most of the wait happens before anyone picks the request up. Handling it automatically the moment it arrives removes almost all of that wait.',
  working: 'Most of the time is hands-on work. Automating the steps themselves gives the biggest gain.',
  requester: 'Most of the wait is for the requester to send missing information. Add the missing questions to the request form before automating anything.',
  approval: 'Most of the wait is for approval. Route approvals to the right manager automatically, with reminders, and pre-approve the lowest-risk cases.',
  specialist: 'Most of the wait is with specialists. A decision guide or knowledge article for first-line staff cuts escalations.',
};
