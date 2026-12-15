import '../../../../../../test/dom';
import React from 'react';
import { fireEvent, render, cleanup } from '@testing-library/react';
import { MessagesV2 } from './messages.v2';

const mockData: Record<string,any> = {};
const mockFetch = jest.fn();
jest.mock('swr',()=>({__esModule:true,default:(path:string)=>({data:mockData[path],mutate:jest.fn()})}));
jest.mock('@gitroom/helpers/utils/custom.fetch',()=>({useFetch:()=>mockFetch}));
jest.mock('@gitroom/react/toaster/toaster',()=>({useToaster:()=>({show:jest.fn()})}));
jest.mock('@gitroom/react/translation/get.transation.service.client',()=>({
  useT:()=> (_key:string,fallback:string)=>fallback,
}));
jest.mock('@gitroom/frontend/components/features/ui/kit.v2',()=>({
  PageV2:({children}:any)=>children, CardV2:({children}:any)=>children,
  EmptyV2:({children}:any)=>children,buttonV2:{},inputV2:'',
}));

beforeEach(()=>{
  window.HTMLElement.prototype.scrollIntoView=jest.fn();
  mockData['/messages/channels']=[{id:'ch',name:'Channel',templates:true,identifier:'whatsapp'}];
  const conversations = ['Ann','Bob'].map(name=>({
    id:name,participant:{id:name,name},snippet:'Hello',updatedAt:'2026-12-12T09:00:00.000Z',
  }));
  mockData['/messages/ch/conversations']={access:'granted',conversations};
  for (const c of conversations) {
    mockData['/messages/ch/conversations/'+c.id]={participant:c.participant,canReply:false,messages:[]};
  }
  mockData['/messages/ch/templates']=[{id:'a',name:'ready',language:'en_US',body:'Ready for collection',status:'APPROVED',variables:0}];
});
afterEach(cleanup);

it('REVIEW – choosing a different recipient resets the selected template with warm data',()=>{
  const view=render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Ann'));
  fireEvent.change(view.getByLabelText('Approved template'),{target:{value:'ready|en_US'}});
  expect((view.getByText('Send template') as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(view.getByText('Bob'));
  expect((view.getByLabelText('Approved template') as HTMLSelectElement).value).toBe('');
});

it('REVIEW – clicking the already selected conversation preserves an unsent reply',()=>{
  mockData['/messages/ch/conversations/Ann'].canReply=true;
  const view=render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Ann'));
  fireEvent.change(view.getByRole('textbox'),{target:{value:'I will check'}});
  fireEvent.click(view.getByText('Ann'));
  expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('I will check');
});
