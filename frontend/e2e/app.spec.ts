import { expect, test, type Page } from '@playwright/test';

const adminEmail = process.env.E2E_ADMIN_EMAIL;
const adminPassword = process.env.E2E_ADMIN_PASSWORD;

const measureHorizontalOverflow = (page: Page) => page.evaluate(() => {
  const viewport = document.documentElement.clientWidth;
  const offenders = Array.from(document.querySelectorAll<HTMLElement>('body *'))
    .map((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        className: element.getAttribute('class'),
        right: Math.round(bounds.right),
        width: Math.round(bounds.width),
      };
    })
    .filter((element) => element.right > viewport + 1)
    .sort((left, right) => right.right - left.right)
    .slice(0, 10);
  return {
    viewport,
    content: document.documentElement.scrollWidth,
    offenders,
  };
});

test('public browse filters items through the API', async ({ page }) => {
  await page.goto('/items');
  await expect(page.getByRole('heading', { name: 'Around your campus' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search lost and found items' })).toHaveCSS('font-size', '15px');
  await expect(page.getByRole('button', { name: 'All items' })).toHaveCSS('font-size', '14px');

  const foundFilter = page.getByRole('button', { name: 'Found', exact: true });
  const foundItemsResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/api/items') && url.searchParams.get('type') === 'Found';
  });
  await foundFilter.click();
  await expect(foundFilter).toHaveAttribute('aria-pressed', 'true');
  const response = await foundItemsResponse;
  expect(response.ok()).toBe(true);
  expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
});

test('threads show the login action with readable button text', async ({ page }) => {
  await page.goto('/threads');

  const loginLink = page.getByRole('link', { name: 'Log in to start a thread' });
  await expect(loginLink).toBeVisible();
  await expect(loginLink).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('student records stays available from item reports and lost-item matches', async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    test.skip(true, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run this test.');
    return;
  }

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email address' }).fill(adminEmail);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: '→ Log in' }).click();
  await expect(page).toHaveURL(/\/items$/);

  for (const adminPage of ['/admin-dashboard/reports', '/admin-dashboard/matches']) {
    await page.goto(adminPage);
    const studentRecordsLink = page
      .getByRole('navigation', { name: 'Administrator sections' })
      .getByRole('link', { name: 'Student records' });
    await expect(studentRecordsLink).toBeVisible();
    await studentRecordsLink.click();
    await expect(page).toHaveURL(/\/admin-dashboard\/students$/);
  }
});

test('administrators can open lost and found reports from the home page', async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    test.skip(true, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run this test.');
    return;
  }

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email address' }).fill(adminEmail);
  await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
  await page.getByRole('button', { name: '→ Log in' }).click();
  await expect(page).toHaveURL(/\/items$/);

  await page.goto('/');
  await page.getByRole('link', { name: /I lost something/ }).click();
  await expect(page).toHaveURL(/\/report-item\?type=lost$/);
  await expect(page.getByRole('heading', { name: 'Report an item' })).toBeVisible();

  await page.goto('/');
  await page.getByRole('link', { name: /I found something/ }).click();
  await expect(page).toHaveURL(/\/report-item\?type=found$/);
  await expect(page.getByRole('button', { name: 'I found something' })).toHaveAttribute('aria-pressed', 'true');
});

test('lost-and-found report controls switch type and submit a report', async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    test.skip(true, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run this test.');
    return;
  }

  let createdItemId = '';
  let studentToken = '';
  try {
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email address' }).fill('test-student-1@qcu.test');
    await page.getByRole('textbox', { name: 'Password' }).fill('QcuTest!2026');
    await page.getByRole('button', { name: '→ Log in' }).click();
    await expect(page).toHaveURL(/\/items$/);
    studentToken = await page.evaluate(() => window.localStorage.getItem('qcu-lost-and-found-token')) ?? '';

    await page.goto('/report-item?type=lost');
    const lostButton = page.getByRole('button', { name: 'I lost something' });
    const foundButton = page.getByRole('button', { name: 'I found something' });
    await expect(lostButton).toHaveAttribute('aria-pressed', 'true');
    await foundButton.click();
    await expect(foundButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Current custody or storage location *')).toBeVisible();
    await lostButton.click();
    await expect(lostButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Current custody or storage location *')).toHaveCount(0);

    await page.getByRole('textbox', { name: 'Item name *' }).fill(`E2E lost report ${Date.now()}`);
    await page.locator('input[type="date"]').fill(new Date().toISOString().slice(0, 10));
    await page.getByRole('textbox', { name: 'Public description *' }).fill('Temporary report for checking the lost-item form.');
    await page.getByRole('textbox', { name: 'Approximate campus location *' }).fill('Testing building');
    const createResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/items') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Post lost item →' }).click();
    const createdResponse = await createResponse;
    expect(createdResponse.ok()).toBe(true);
    createdItemId = (await createdResponse.json() as { id: string }).id;
    await expect(page.getByRole('heading', { name: 'Your lost item report is saved.' })).toBeVisible();
  } finally {
    if (createdItemId && studentToken) {
      await page.request.delete(`http://localhost:5173/api/items/${createdItemId}`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
    }
  }
});

test('thread owners and administrators can delete threads', async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    test.skip(true, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run this test.');
    return;
  }

  let createdThreadId = '';
  let createdThreadToken = '';
  try {
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email address' }).fill('test-student-1@qcu.test');
    await page.getByRole('textbox', { name: 'Password' }).fill('QcuTest!2026');
    await page.getByRole('button', { name: '→ Log in' }).click();
    await expect(page).toHaveURL(/\/items$/);
    createdThreadToken = await page.evaluate(() => window.localStorage.getItem('qcu-lost-and-found-token')) ?? '';

    await page.goto('/threads');
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Threads' })).toHaveCSS('font-size', '13.75px');
    await page.getByRole('button', { name: '+ Start a thread' }).click();
    await expect(page.getByRole('heading', { name: 'Community threads' })).toHaveCSS('font-size', '50px');
    const title = `E2E deletable thread ${Date.now()}`;
    await page.getByRole('textbox', { name: 'Thread title' }).fill(title);
    const threadMessage = page.getByRole('textbox', { name: 'Message' });
    await threadMessage.fill('This thread is for deletion permissions testing.');
    await threadMessage.press('Shift+Enter');
    await threadMessage.type('This line is entered with Shift+Enter.');
    await expect(threadMessage).toHaveValue('This thread is for deletion permissions testing.\nThis line is entered with Shift+Enter.');
    const createResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/threads') && response.request().method() === 'POST');
    await threadMessage.press('Enter');
    const created = await createResponse;
    expect(created.ok()).toBe(true);
    createdThreadId = (await created.json() as { id: string }).id;

    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    const deleteButton = page.getByRole('button', { name: `Delete thread: ${title}` });
    await expect(deleteButton).toBeVisible();
    await expect(page.locator('.thread-card__content > p').first()).toHaveCSS('font-size', '20px');
    await page.getByRole('button', { name: `View replies for ${title}: 0` }).click();
    const ownerDialog = page.getByRole('dialog', { name: title });
    await expect(ownerDialog.getByText('No replies yet. Start the conversation.')).toBeVisible();
    const replyBox = ownerDialog.getByRole('textbox', { name: `Write a reply to ${title}` });
    await replyBox.fill('First separate reply.');
    await replyBox.press('Shift+Enter');
    await replyBox.type('This line is entered with Shift+Enter.');
    await expect(replyBox).toHaveValue('First separate reply.\nThis line is entered with Shift+Enter.');
    await replyBox.press('Enter');
    await expect(ownerDialog.getByText('First separate reply.')).toBeVisible();
    await replyBox.fill('Second separate reply.');
    await ownerDialog.getByRole('button', { name: 'Post reply' }).click();
    await expect(ownerDialog.locator('.thread-dialog__reply')).toHaveCount(2);
    await expect(ownerDialog.getByText('Second separate reply.')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const dialogDimensions = await measureHorizontalOverflow(page);
    expect(
      dialogDimensions.content,
      `the replies dialog should fit on mobile: ${JSON.stringify(dialogDimensions.offenders)}`,
    ).toBeLessThanOrEqual(dialogDimensions.viewport);
    await page.setViewportSize({ width: 1280, height: 800 });
    await ownerDialog.getByRole('button', { name: 'Close replies' }).click();

    await page.getByRole('button', { name: 'Log out' }).click();
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email address' }).fill(adminEmail);
    await page.getByRole('textbox', { name: 'Password' }).fill(adminPassword);
    await page.getByRole('button', { name: '→ Log in' }).click();
    await expect(page).toHaveURL(/\/items$/);
    await page.goto('/threads');

    const adminDeleteButton = page.getByRole('button', { name: `Delete thread: ${title}` });
    await expect(adminDeleteButton).toBeVisible();
    await page.getByRole('button', { name: `View replies for ${title}: 2` }).click();
    const adminDialog = page.getByRole('dialog', { name: title });
    await expect(adminDialog.locator('.thread-dialog__reply')).toHaveCount(2);
    await expect(adminDialog.getByText('First separate reply.')).toBeVisible();
    await expect(adminDialog.getByText('Second separate reply.')).toBeVisible();
    await adminDialog.getByRole('button', { name: 'Close replies' }).click();
    page.once('dialog', (dialog) => void dialog.accept());
    await adminDeleteButton.click();
    await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Thread deleted.');
  } finally {
    if (createdThreadId) {
      const token = createdThreadToken || await page.evaluate(() => window.localStorage.getItem('qcu-lost-and-found-token'));
      if (token) {
        await page.request.delete(`http://localhost:5173/api/threads/${createdThreadId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  }
});

test('public pages fit a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const route of ['/', '/items', '/threads', '/safety-help', '/login']) {
    await page.goto(route);
    await expect(page.locator('main')).toBeVisible();

    const dimensions = await measureHorizontalOverflow(page);
    expect(
      dimensions.content,
      `${route} should not overflow horizontally: ${JSON.stringify(dimensions.offenders)}`,
    ).toBeLessThanOrEqual(dimensions.viewport);
  }
});

test('the removed vault URL no longer opens a vault page', async ({ page }) => {
  await page.goto('/admin-dashboard/vault');

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vault & physical handover' })).toHaveCount(0);
});

test('signup legal documents open in dialogs without clearing form values', async ({ page }) => {
  await page.goto('/register');
  await page.getByRole('textbox', { name: 'Full name' }).fill('E2E Signup User');
  await page.getByRole('textbox', { name: 'CCS student number' }).fill('24-5678');
  await page.getByRole('textbox', { name: 'Course / program' }).fill('BSCS');
  await page.getByRole('combobox', { name: 'Year level' }).selectOption('2nd Year');
  await page.getByRole('textbox', { name: 'University email' }).fill('signup-e2e@qcu.test');
  await page.getByLabel('Password', { exact: true }).fill('E2eSignup!2026');
  await page.getByLabel('Confirm password').fill('E2eSignup!2026');

  await page.getByRole('button', { name: 'Terms of Service' }).click();
  await expect(page.getByRole('dialog', { name: 'Terms of Service' })).toBeVisible();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('E2E Signup User');
  await expect(page.getByRole('textbox', { name: 'CCS student number' })).toHaveValue('24-5678');
  await page.getByRole('button', { name: 'Close Terms of Service' }).click();

  await page.getByRole('button', { name: 'Privacy Notice' }).click();
  await expect(page.getByRole('dialog', { name: 'Privacy Notice' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('E2E Signup User');
  await expect(page.getByRole('textbox', { name: 'University email' })).toHaveValue('signup-e2e@qcu.test');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('E2eSignup!2026');
  await expect(page.getByLabel('Confirm password')).toHaveValue('E2eSignup!2026');
});

test('safety, terms, and privacy body text shares readable sizing and legal pages use a single column', async ({ page }) => {
  const bodyFontSizes: string[] = [];

  for (const [route, selector] of [
    ['/safety-help', '.safety-tip p'],
    ['/terms', '.legal-content p'],
    ['/privacy', '.legal-content p'],
  ]) {
    await page.goto(route);
    const body = page.locator(selector).first();
    await expect(body).toBeVisible();
    bodyFontSizes.push(await body.evaluate((element) => getComputedStyle(element).fontSize));
  }

  expect(new Set(bodyFontSizes).size).toBe(1);
  expect(Number.parseFloat(bodyFontSizes[0])).toBeGreaterThanOrEqual(16);
  await page.goto('/terms');
  await expect(page.locator('.legal-content')).toBeVisible();
  await expect(page.locator('.info-steps')).toHaveCount(0);
});

test('invalid login displays an accessible error', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email address' }).fill('invalid-e2e@qcu.test');
  await page.getByRole('textbox', { name: 'Password' }).fill('invalid-e2e-password');

  const loginResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: '→ Log in' }).click();
  expect((await loginResponse).status()).toBe(401);
  await expect(page.getByRole('alert')).toBeVisible();
});
