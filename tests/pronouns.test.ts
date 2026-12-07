import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSecondPerson } from '../shared/pronouns.ts';

test("the user's first person becomes the bot's second person", () => {
  assert.equal(toSecondPerson('Uploading my mac important files to drive'), 'Uploading your Mac important files to drive');
  assert.equal(toSecondPerson('My invoices for March'), 'Your invoices for March');
  assert.equal(toSecondPerson('how do I reset my router'), 'how do you reset your router');
  assert.equal(toSecondPerson("I'm late, email me the notes I wrote myself"), "You're late, email you the notes you wrote yourself");
  assert.equal(toSecondPerson('I am moving our launch'), 'You are moving your launch');
  assert.equal(toSecondPerson('Send us the deck we made'), 'Send you the deck you made');
  assert.equal(toSecondPerson('Back up my iphone and macbook'), 'Back up your iPhone and MacBook');
});

test('words that only look like pronouns stay', () => {
  assert.equal(toSecondPerson('Book the 8 am flight to the US'), 'Book the 8 am flight to the US');
  assert.equal(toSecondPerson('Finding cheap flights to Bangkok'), 'Finding cheap flights to Bangkok');
  assert.equal(toSecondPerson('Reading the Mac mini manual'), 'Reading the Mac mini manual');
  assert.equal(toSecondPerson(''), '');
});
