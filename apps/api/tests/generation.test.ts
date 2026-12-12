import assert from 'node:assert/strict';
import { test } from 'node:test';
import OpenAI from 'openai';
import { chatLimits } from '../src/config/chat.js';
import { buildContext, createGenerator } from '../src/rag/generator.js';
import { validateGeneratedAnswer } from '../src/rag/generation-validation.js';
import {
  insufficientEvidence,
  validateAnswer,
  type SourceChunk,
} from '../src/rag/validator.js';
import { AppError } from '../src/modules/errors.js';

const source: SourceChunk = {
  id: 'chunk',
  versionId: 'version',
  documentId: 'document',
  documentName: 'Example handbook',
  versionNumber: 1,
  pageNumber: 1,
  content:
    'Paid leave: 20 days annually. Remote work requires manager approval.',
  tokenCount: 15,
  distance: 0.4,
  sourceId: 'S1',
};
const second = {
  ...source,
  id: 'second',
  sourceId: 'S2',
  content: 'Sick leave: 10 days annually.',
};
const valid = () => ({
  status: 'ANSWERED',
  segments: [
    {
      text: 'Employees receive 20 paid leave days annually.',
      sourceIds: ['S1'],
    },
  ],
  citations: [{ sourceId: 'S1', quote: 'Paid leave: 20 days annually.' }],
});
const config = chatLimits.parse({ OPENAI_API_KEY: 'unit-only' });
const context = buildContext('How much paid leave?', [], [source], config);
const signal = () => AbortSignal.timeout(5000);

function provider(outputs: unknown[], finish = 'stop') {
  const requests: {
    messages: { role: string; content: string }[];
    response_format: { json_schema: { schema: unknown } };
  }[] = [];
  const client = new OpenAI({
    apiKey: 'unit-only',
    maxRetries: 0,
    fetch: async (_url, init) => {
      assert.equal(typeof init?.body, 'string');
      requests.push(JSON.parse(String(init?.body)));
      const output = outputs[Math.min(requests.length - 1, outputs.length - 1)];
      return new Response(
        JSON.stringify({
          id: 'completion',
          object: 'chat.completion',
          created: 0,
          model: 'example',
          choices: [
            {
              index: 0,
              finish_reason: finish,
              message: {
                role: 'assistant',
                content: JSON.stringify(output),
                refusal: null,
              },
            },
          ],
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    },
  });
  return { requests, generate: createGenerator(config, client) };
}

test('constructs missing inline markers and passes the unchanged final citation checks', () => {
  const generated = valid();
  assert.equal(
    validateAnswer(
      {
        status: 'ANSWERED',
        answer: generated.segments[0]!.text,
        citations: generated.citations,
      },
      [source],
    ),
    null,
  );
  const result = validateGeneratedAnswer(generated, [source]);
  assert.ok(result.ok);
  assert.match(result.answer.answer, /\[S1\]/);
  assert.deepEqual(validateAnswer(result.answer, [source]), result.answer);
});

test('cites every sentence and line of multi-sentence segments', () => {
  const generated = valid();
  generated.segments[0]!.text =
    'Employees receive 20 paid leave days annually. Remote work requires approval.\nAsk your manager for approval.';
  const result = validateGeneratedAnswer(generated, [source]);
  assert.ok(result.ok);
  assert.equal(result.answer.answer.match(/\[S1\]/g)?.length, 3);
});

test('supports multiple sources and safely normalizes exact quotes', () => {
  const generated = valid();
  generated.segments[0]!.sourceIds.push('S2');
  generated.citations[0]!.quote = 'Paid leave: 20\n days annually.';
  generated.citations.push({ sourceId: 'S2', quote: second.content });
  const result = validateGeneratedAnswer(generated, [source, second]);
  assert.ok(result.ok);
  assert.match(result.answer.answer, /\[S1\] \[S2\]/);
});

for (const [name, change] of [
  [
    'unknown source',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.sourceIds = ['S9'];
    },
  ],
  [
    'missing segment sources',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.sourceIds = [];
    },
  ],
  [
    'duplicate segment sources',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.sourceIds.push('S1');
    },
  ],
  [
    'fabricated quote',
    (a: ReturnType<typeof valid>) => {
      a.citations[0]!.quote = 'Paid leave: 90 days annually.';
    },
  ],
  [
    'duplicate citation',
    (a: ReturnType<typeof valid>) => {
      a.citations.push(a.citations[0]!);
    },
  ],
  [
    'unused citation',
    (a: ReturnType<typeof valid>) => {
      a.citations.push({ sourceId: 'S2', quote: second.content });
    },
  ],
  [
    'missing citation',
    (a: ReturnType<typeof valid>) => {
      a.citations = [];
    },
  ],
  [
    'injected marker',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.text += ' [S9]';
    },
  ],
  [
    'unclosed marker',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.text += ' [S1';
    },
  ],
  [
    'numeric footnote',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.text += ' [1]';
    },
  ],
  [
    'null character',
    (a: ReturnType<typeof valid>) => {
      a.segments[0]!.text += '\0';
    },
  ],
  [
    'oversized rendered answer',
    (a: ReturnType<typeof valid>) => {
      a.segments = Array.from({ length: 40 }, () => ({
        text: 'Supported '.repeat(50),
        sourceIds: ['S1'],
      }));
    },
  ],
] as const)
  test(`rejects ${name}`, () => {
    const generated = valid();
    change(generated);
    assert.equal(
      validateGeneratedAnswer(generated, [source, second]).ok,
      false,
    );
  });

test('rejects an abstention carrying claims or citations', () => {
  assert.equal(
    validateGeneratedAnswer({ ...valid(), status: 'INSUFFICIENT_EVIDENCE' }, [
      source,
    ]).ok,
    false,
  );
});

test('accepts genuine insufficient evidence without constructing claims', async () => {
  const fake = provider([
    { status: 'INSUFFICIENT_EVIDENCE', segments: [], citations: [] },
  ]);
  assert.deepEqual(
    await fake.generate(context, signal()),
    insufficientEvidence(),
  );
  assert.equal(fake.requests.length, 1);
});

test('retries with the exact quote failure and returns corrected output', async () => {
  const invalid = valid();
  invalid.citations[0]!.quote = 'Invented paid leave allowance.';
  const fake = provider([invalid, valid()]);
  const result = await fake.generate(context, signal());
  assert.equal(result.status, 'ANSWERED');
  assert.equal(fake.requests.length, 2);
  assert.match(
    fake.requests[1]!.messages[0]!.content,
    /Validation failure: QUOTE_NOT_IN_SOURCE:S1/,
  );
  assert.doesNotMatch(
    fake.requests[1]!.messages[0]!.content,
    /Invented paid leave allowance/,
  );
  assert.match(
    JSON.stringify(fake.requests[0]!.response_format.json_schema.schema),
    /segments/,
  );
});

test('two invalid generations raise a distinct failure rather than insufficient evidence', async () => {
  const invalid = valid();
  invalid.segments[0]!.sourceIds = ['S9'];
  const fake = provider([invalid]);
  await assert.rejects(
    fake.generate(context, signal()),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 502 &&
      error.code === 'GENERATION_VALIDATION_FAILED',
  );
  assert.equal(fake.requests.length, 2);
  assert.match(
    fake.requests[1]!.messages[0]!.content,
    /SOURCE_MISSING_FROM_CONTEXT_OR_CITATIONS/,
  );
});

test('truncated output cannot be accepted even if its JSON would validate', async () => {
  const fake = provider([valid()], 'length');
  await assert.rejects(fake.generate(context, signal()), {
    code: 'GENERATION_VALIDATION_FAILED',
  });
  assert.match(fake.requests[1]!.messages[0]!.content, /INCOMPLETE_OUTPUT/);
});

test('no retrieved context returns insufficient evidence without a provider call', async () => {
  const fake = provider([valid()]);
  assert.deepEqual(
    await fake.generate({ sources: [], prompt: '' }, signal()),
    insufficientEvidence(),
  );
  assert.equal(fake.requests.length, 0);
});

test('final validation still rejects an uncited follow-on sentence', () => {
  const generated = valid();
  assert.equal(
    validateAnswer(
      {
        status: 'ANSWERED',
        answer: 'Employees receive leave [S1]. Uncited extra claim.',
        citations: generated.citations,
      },
      [source],
    ),
    null,
  );
});

test('malformed segments get a precise structural path on retry', async () => {
  const fake = provider([
    { ...valid(), segments: [{ text: 'A supported claim.' }] },
    valid(),
  ]);
  assert.equal((await fake.generate(context, signal())).status, 'ANSWERED');
  assert.match(
    fake.requests[1]!.messages[0]!.content,
    /INVALID_GENERATION_SHAPE:segments\.0\.sourceIds/,
  );
});

test('transport failure stays AI_UNAVAILABLE and is not reported as insufficient evidence', async () => {
  const client = new OpenAI({
    apiKey: 'unit-only',
    maxRetries: 0,
    fetch: async () => {
      throw new Error('Simulated connection failure');
    },
  });
  await assert.rejects(createGenerator(config, client)(context, signal()), {
    code: 'AI_UNAVAILABLE',
  });
});
