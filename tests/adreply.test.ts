// A gateway's "used up, top up" sent as a normal reply, told apart from a model's own words (shared/adreply.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { aboutPaying, HOLD, isNotice, mayBeNotice, noticeKey } from '../shared/adreply';

test('notices', () => {
  for (const t of [
    'Sorry, to prevent abuse of free resources, accounts that have not been recharged can only try 10 times. You can increase the free quota after recharging; https://console.aihubmix.com/topup',
    'Your subscription has expired.\n\nAPI key status: expired\nUSDT balance: 0 USDT',
    'You have used up your free quota for this model. Please top up to continue.',
    'Your free quota has been exhausted. Please recharge your account: https://example.com/topup',
    "You've reached your daily limit for free models. Try again tomorrow.",
    'Insufficient balance. Please add credits to keep using this model.',
    'Top up to unlock more quota.',
    'Sorry, you have exceeded the free tier limit. Upgrade your plan for higher limits.',
    '您的免费额度已用完，请充值后继续使用。',
    '余额不足，请充值。',
  ])
    assert.ok(isNotice(t), t);
});

test('answers', () => {
  for (const t of [
    'The build fails because the Node heap limit was exceeded. Upgrade to Node 22 or raise --max-old-space-size.',
    'GitHub rejected the download: the anonymous request limit was reached. Upgrade to an authenticated token and run it again.',
    'Done. The wallet screen shows a "Top up" button when the balance is insufficient.',
    'You have reached the 2 MB limit set in nginx.conf. Raise client_max_body_size.',
    "You've hit GitHub's rate limit. Wait an hour or use a token.",
    'Your account page fails because the credits column is null once the quota is reached.',
    'I added the check: when credits run out, users can buy more on the billing page.',
    '',
    'ok',
    'I fixed the rate limit check in `api.ts`: it now returns 429 once the quota is exceeded.',
    'The build failed because the disk quota was exceeded. I cleared the cache and it passes now.',
    'The test for insufficient balance passes. I also renamed `topUp` in the wallet service.'.replace('topUp', 'addFunds'),
    'Done. The upgrade to React 20 is finished, and the bundle limit was raised.',
    'I reached the context limit of this file, so I read it in two parts.',
    'You have 3 failing tests. The free list in allocator.c is exhausted when the pool wraps.',
    'Your account page now shows the balance next to the name.',
    'Example:\n```\nYour quota is used up, please top up.\n```',
    `You have used up your free quota. Please top up. ${'More words. '.repeat(100)}`,
  ])
    assert.ok(!isNotice(t), t);
});

test('an ordinary reply is held back only for its first words', () => {
  assert.ok(mayBeNotice('Hello'));
  assert.ok(!mayBeNotice('a '.repeat(HOLD)));
  assert.equal(noticeKey('Used 10/10 today.\n Ref 12'), noticeKey('used 9/10 today. ref 77'));
});

test('a question about a 402 or a quota is a talk about paying; a line number is not', () => {
  for (const q of ['Why does my deploy fail with HTTP 402 from OpenRouter?', 'I get "insufficient_quota"', 'what does status 429 mean', 'show my credits on the page']) assert.ok(aboutPaying(q), q);
  for (const q of ['hi', 'fix the bug in line 402', '429 tests passed', '402\t  error = x', '429\nresponse = 1']) assert.ok(!aboutPaying(q), q);
});
