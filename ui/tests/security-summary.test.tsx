import {render,screen} from '@testing-library/react';
import {it,expect} from 'vitest';
import {SecuritySummary} from '../src/SecuritySummary';
it('keeps an empty security result separate from coverage',()=>{
 render(<SecuritySummary problems={[]} />);
 screen.getByText('No security findings recorded.');
 screen.getByText(/does not establish that the project is secure/);
 expect(screen.queryByText('Passed')).toBeNull();
});
