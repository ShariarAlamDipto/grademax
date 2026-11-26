import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeTopicCodes } from '../src/lib/topicCodes'

test('Chemistry 4CH1 spec sub-topic codes pass through unchanged', () => {
  assert.deepEqual(normalizeTopicCodes(['1(a)', '2(h)', '4(e)']), ['1(a)', '2(h)', '4(e)'])
})

test('dotted granular codes pass through unchanged', () => {
  assert.deepEqual(normalizeTopicCodes(['1.1', '2.11']), ['1.1', '2.11'])
})

test('mapped FPM/Physics codes and plain numerics still normalize', () => {
  assert.deepEqual(normalizeTopicCodes(['SLG', '3', '1b']), ['5', '3', '1'])
})
