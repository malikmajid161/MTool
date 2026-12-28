import {it,expect} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import {BrowserDesk} from '../src/BrowserDesk';
it('uses the project hub and companion for hosted file and repository reviews',()=>{
 history.replaceState(null,'','/?projects');
 const {container}=render(<BrowserDesk/>);
 expect(container.querySelector('.project-hub .project-title')).toBeVisible();
 expect(screen.getByText('Project companion')).toBeVisible();
 expect(screen.getByText('Recent reports')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'GitHub'}));
 expect(screen.getByPlaceholderText('owner/repository')).toBeVisible();
});
