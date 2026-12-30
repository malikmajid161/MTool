import {fireEvent,render,screen} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {Findings} from '../src/ReportDetails'
import type {HealthProblem} from '../../contracts/health'
const problem={id:'a',title:'Large files',place:{file:'package.json',line:15,certainty:'exact',first_line:15,lines:['"example": "1"']},more_places:[{file:'src/Home.jsx',line:1},{file:'../bad',line:3}],evidence:['src/Home.jsx: 689 lines']} as HealthProblem
it('opens evidence and other locations without interpreting totals as line numbers',()=>{
 render(<Findings problems={[problem]} folder="C:/My Project"/>)
 expect(screen.getByText('package.json:15').closest('a')?.getAttribute('href')).toBe('vscode://file/C:/My%20Project/package.json:15')
 expect(screen.getByText('src/Home.jsx: 689 lines').closest('a')?.getAttribute('href')).toBe('vscode://file/C:/My%20Project/src/Home.jsx:1')
 expect(screen.getByText('src/Home.jsx:1').closest('a')).toBeTruthy()
 expect(screen.getByText('../bad:3').closest('a')).toBeNull()
})
it('opens a remote location when no local checkout is known',()=>{
 render(<Findings problems={[problem]} folder="org/app"/>)
 expect(screen.getByText('package.json:15').closest('a')?.getAttribute('href')).toBe('https://github.com/org/app/blob/HEAD/package.json#L15')
})
it('explains package references and offers a fix review even before a verified plan',()=>{
 let target=''
 render(<Findings problems={[{...problem,area:'packages',title:'Installed packages have known weaknesses'}]} review={id=>target=id}/>)
 screen.getByRole('button',{name:'Prepare fix'}).click()
 expect(target).toBe('a')
 expect(screen.getByText(/Dependency declaration/)).toBeTruthy()
})
it('shows file totals without presenting the first import as faulty',()=>{
 render(<Findings problems={[{...problem,area:'structure',title:'3 files have more than 500 lines'}]}/>)
 expect(screen.queryByText(/Exact location/)).toBeNull()
 expect(screen.getByText(/Whole file/)).toBeTruthy()
})
it('requires an explicit license selection before creation',()=>{
 render(<Findings problems={[{...problem,area:'documents',title:'The project has no license'}]}/>)
 expect(screen.getByText('Add LICENSE with Mtool')).toBeTruthy()
 expect(screen.queryByText(/Approve and create/)).toBeNull()
})
it('explains a static preview request failure before suggesting a project edit',async()=>{
 const request={...problem,area:'interface',title:'A file or request on the page fails',step:'site:public',proof:'ran',state:'new',place:null,more_places:[],
   verification:{verdict:'needs-human',reason:'No verifier rule for this title.'},
   evidence:['http://127.0.0.1:50418/static/style.css: status 404']} as const;
 const api=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({error:{message:'The project is busy.'}},{status:409}))
 render(<Findings examination="exam-1" problems={[{...request,evidence:[...request.evidence],more_places:[]}]} steps={[{id:'site:public',message:'Static files · 3 browser requests'}]} review={()=>{}}/>)
 expect(screen.getByText('/static/style.css')).toBeVisible()
 expect(screen.getByText(/static preview/i)).toBeVisible()
 expect(api).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Check running website'}))
 expect(await screen.findByRole('alert')).toHaveTextContent('The project is busy.')
 expect(api).toHaveBeenCalledWith('/api/examinations/exam-1/problems/a/website',expect.objectContaining({method:'POST',body:'{"allow_runs":true}'}))
 expect(screen.getByRole('button',{name:'Check running website'})).toBeEnabled()
 expect(screen.queryByText(/No verifier rule/)).toBeNull()
 expect(screen.queryByText('Approve and fix')).toBeNull()
})
