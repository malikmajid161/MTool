import { useState, type ReactNode } from 'react';
import type { HealthProblem } from '../../contracts/health';

export function themeStorageFailure(item:HealthProblem) {
  const place=item.place;
  if (item.title!=='An error is caught and thrown away' || !place || !Array.isArray(place.lines)) return false;
  const index=place.line-place.first_line;
  const line=place.lines[index];
  return typeof line==='string' && /localStorage\.setItem\s*\(/.test(line) &&
    /catch\s*\{\s*\}/.test(line) && /theme/i.test(place.lines.slice(Math.max(0,index-2),index+1).join(' '));
}

export function ThemeOutcome({item}:{item:HealthProblem}) {
  if(!themeStorageFailure(item))return null;
  return <p><strong>Check the user experience.</strong>{' '}
    Block site storage and change the theme. Confirm the theme changes and a warning appears on screen.
    A console log alone won’t tell users that saving failed.</p>;
}

const example = `catch {
  notify("Theme changed, but your preference could not be saved.", "rejected");
}`;

export function ThemeGuide({item, link}: {item:HealthProblem; link?:ReactNode}) {
  const [feedback,setFeedback]=useState('');
  const place=item.place!;
  return <div className="manual-advice">
    <h2>Tell users if their theme could not be saved</h2>
    <p>Keep the theme change. In the empty <code>catch</code>, warn that the preference may reset on reload.</p>
    <div className="source-bar">
      {link}
      <span>Manual edit · No files changed</span>
    </div>
    <details>
      <summary>Show code example</summary>
      <p>Replace only <code>{'catch {}'}</code> on line {place.line}. Adapt <code>notify</code> to your app’s message function.</p>
      <pre aria-label="Example catch block">{example}</pre>
      <button type="button" onClick={async()=>{
        try {await navigator.clipboard.writeText(example);setFeedback('Example copied.')}
        catch {setFeedback('Select the example above to copy it.')}
      }}>Copy example</button> <span role="status">{feedback}</span>
      <p><strong>Test it</strong> · Block site storage and switch themes. The theme should change and the message should appear.</p>
    </details>
  </div>;
}
