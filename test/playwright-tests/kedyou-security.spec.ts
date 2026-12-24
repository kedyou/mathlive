import type { MathfieldElement } from '../../src/public/mathfield-element';

import { test, expect } from '@playwright/test';

test('pasted atoms cannot style anything outside of the mathfield', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  const mf = page.locator('#mf-1');
  await mf.focus();

  // Use a synthetic event: any web page can put this data on the clipboard
  const pastedColor = (color: string) =>
    mf.evaluate((mfe: MathfieldElement, color) => {
      mfe.value = '';
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        'application/json+mathlive',
        JSON.stringify([{ type: 'mord', value: 'x', style: { color } }])
      );
      const event = new ClipboardEvent('paste', {
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      // Firefox ignores a `clipboardData` passed to the constructor
      Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      mfe.shadowRoot!.querySelector('[contenteditable]')!.dispatchEvent(event);
    }, color);

  const fixedElements = () =>
    mf.evaluate(
      (mfe: MathfieldElement) =>
        [...mfe.shadowRoot!.querySelectorAll('.ML__base *')].filter(
          (x) => getComputedStyle(x).position === 'fixed'
        ).length
    );
  const content = page.locator('#mf-1 .ML__base');

  await pastedColor('red;position:fixed;inset:0');
  await expect(content).toContainText('x');
  expect(await fixedElements()).toBe(0);

  // A valid color is still pasted
  await pastedColor('rgb(1, 2, 3)');
  await expect(content.locator('[style*="rgb(1, 2, 3)"]')).toHaveCount(1);
});
