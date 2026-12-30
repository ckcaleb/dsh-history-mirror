import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatRawLog, normalizeTranscript, parseRawLog, validateImportableLog,
  isOrdinarySessionHeader, transcriptSummary,
} from '../lib/transcript.js'

const header = {
  version: 4,
  id: 'session-source-1',
  createdAt: 1000,
  cwd: '/src/project',
  isSeeded: false,
  agentPreset: 'standard',
}

const events = [
  { type: 'turn/start', seq: 0, time: 1001, data: { turn: 0 } },
  { type: 'user/message', seq: 1, time: 1002, data: {
    content: [{ type: 'text', text: '你好' }],
    source: { kind: 'user' }, role: 'user', id: 'm1',
  }, surfaceOp: 'append' },
  { type: 'user/message', seq: 2, time: 1003, data: {
    content: [{ type: 'text', text: '<system-reminder>ignore me</system-reminder>' }],
    source: { kind: 'runtime-context' }, role: 'user', id: 'm2',
  }, surfaceOp: 'append' },
  { type: 'assistant/message', seq: 3, time: 1004, data: {
    turn: 0, step: 0,
    message: {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: '思考过程' },
        { type: 'text', text: '回答正文' },
        { type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"cmd":"ls"}' },
      ],
      source: { kind: 'model', provider: 'x', model: 'y' },
    },
    stream: [],
  } },
  { type: 'tool/call', seq: 4, time: 1005, data: { turn: 0, step: 0, callId: 'c1', name: 'bash', arguments: '{"cmd":"ls"}' } },
  { type: 'tool/result', seq: 5, time: 1006, data: {
    turn: 0, step: 0,
    message: {
      role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'a.txt' }],
      source: { kind: 'tool', callId: 'c1' }, id: 'm3',
    },
  } },
  { type: 'session/title', seq: 6, time: 1007, data: { title: '测试标题', messageSeqs: [1], source: { kind: 'user' } } },
  { type: 'system/message', seq: 7, time: 1008, data: { turn: 0, step: 0, message: { role: 'system', content: [{ type: 'text', text: 'secret prompt' }], source: { kind: 'system-prompt' }, id: 'm4' } } },
]

test('normalizeTranscript keeps human and assistant content and filters runtime context', () => {
  const transcript = normalizeTranscript({ header, events })
  assert.equal(transcript.sessionId, 'session-source-1')
  assert.equal(transcript.title, '测试标题')
  assert.equal(transcript.messageCount, 3)
  assert.equal(transcript.userMessageCount, 1)
  assert.deepEqual(transcript.entries.map(entry => entry.role), ['user', 'assistant', 'tool'])
  assert.equal(transcript.entries[0].text, '你好')
  assert.equal(transcript.entries[1].text, '回答正文')
  assert.equal(transcript.entries[1].reasoning, '思考过程')
  assert.equal(transcript.entries[1].toolCalls[0].name, 'bash')
  assert.equal(transcript.entries[2].name, 'bash')
  assert.equal(transcript.entries[2].text, 'a.txt')
  assert.ok(!JSON.stringify(transcript).includes('secret prompt'))
  assert.ok(!JSON.stringify(transcript).includes('ignore me'))
  const summary = transcriptSummary(transcript)
  assert.equal(summary.id, 'session-source-1')
  assert.equal(summary.messageCount, 3)
})

test('raw log round trip and import validation', () => {
  const text = formatRawLog(header, events)
  const parsed = parseRawLog(text)
  assert.deepEqual(parsed.header, header)
  assert.deepEqual(parsed.events, events)
  assert.equal(validateImportableLog(parsed.header, parsed.events), true)
  assert.throws(() => validateImportableLog({ ...header, version: 3 }, events), /格式版本/)
  assert.throws(() => validateImportableLog(header, events.slice(1)), /序号不连续/)
  assert.throws(() => parseRawLog('not json'), /头部/)
})

test('ordinary session filter excludes subagent sessions', () => {
  assert.equal(isOrdinarySessionHeader({ origin: 'subagent' }), false)
  assert.equal(isOrdinarySessionHeader({ delegationDepth: 1 }), false)
  assert.equal(isOrdinarySessionHeader({ delegationDepth: 0, agentPreset: 'standard' }), true)
})

test('attachment blocks are summarized without binary payload', () => {
  const transcript = normalizeTranscript({
    header,
    events: [{
      type: 'user/message', seq: 0, time: 1, surfaceOp: 'append',
      data: {
        source: { kind: 'user' }, role: 'user', id: 'x',
        content: [
          { type: 'text', text: '看图' },
          { type: 'image', attachment: { name: 'a.png', mediaType: 'image/png', width: 10, height: 20, bytes: 99 } },
        ],
      },
    }],
  })
  assert.deepEqual(transcript.entries[0].attachments, [{ kind: 'image', name: 'a.png', mediaType: 'image/png', width: 10, height: 20 }])
})
