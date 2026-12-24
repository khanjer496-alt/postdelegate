import '../../../../../../test/dom';
import React, { act } from 'react';
import { fireEvent, render, cleanup } from '@testing-library/react';
import { MessagesV2 } from './messages.v2';

const mockData: Record<string,any> = {};
const mockFetch = jest.fn();
const mockToast = jest.fn();
const mockMutate = jest.fn(async () => undefined);
jest.mock('swr',()=>({__esModule:true,default:(path:string)=>({data:mockData[path],mutate:mockMutate})}));
jest.mock('@gitroom/helpers/utils/custom.fetch',()=>({useFetch:()=>mockFetch}));
jest.mock('@gitroom/react/toaster/toaster',()=>({useToaster:()=>({show:mockToast})}));
jest.mock('@gitroom/react/translation/get.transation.service.client',()=>({
  useT:()=> (_key:string,fallback:string)=>fallback,
}));
jest.mock('@gitroom/frontend/components/features/ui/kit.v2',()=>({
  PageV2:({children, actions}:any)=>require('react').createElement('main', null, actions, children),
  CardV2:({children}:any)=>children,
  EmptyV2:({children}:any)=>children,buttonV2:{},inputV2:'',
}));

beforeEach(()=>{
  jest.clearAllMocks();
  window.HTMLElement.prototype.scrollIntoView=jest.fn();
  mockData['/messages/channels']=[{id:'ch',name:'Channel',templates:true,identifier:'whatsapp'}];
  const conversations = ['Ann','Bob'].map(name=>({
    id:name,participant:{id:name,name},snippet:'Hello',updatedAt:'2026-12-12T09:00:00.000Z',
  }));
  mockData['/messages/ch/conversations']={access:'granted',conversations};
  for (const c of conversations) {
    mockData['/messages/ch/conversations/'+c.id]={participant:c.participant,canReply:false,messages:[]};
  }
  mockData['/messages/ch/templates']=[{id:'a',name:'ready',language:'en_US',category:'UTILITY',body:'Ready for collection',status:'APPROVED',variables:0}];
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

it('keeps unsent text scoped to its conversation on a round trip', () => {
  for (const person of ['Ann', 'Bob']) mockData['/messages/ch/conversations/' + person].canReply = true;
  const view = render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Ann'));
  fireEvent.change(view.getByRole('textbox'), { target: { value: 'For Ann' } });
  fireEvent.click(view.getByText('Bob'));
  expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
  fireEvent.click(view.getByText('Ann'));
  expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('For Ann');
});

it.each([200, 504])('does not erase a draft without a confirmed message id (HTTP %s)', async (status) => {
  mockData['/messages/ch/conversations/Ann'].canReply = true;
  mockFetch.mockResolvedValueOnce(Response.json({ id: '' }, { status }));
  const view = render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Ann'));
  fireEvent.change(view.getByRole('textbox'), { target: { value: 'For Ann' } });
  await act(async () => { fireEvent.click(view.getByText('Send')); });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockMutate).toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/confirm/), 'warning');
  expect((view.getByRole('textbox') as HTMLTextAreaElement).value).toBe('For Ann');
});

it('clears a selected template when a typed number changes', () => {
  const view = render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Templates'));
  const number = view.getByLabelText('Phone number with country code');
  fireEvent.change(number, { target: { value: '+12025550114' } });
  fireEvent.change(view.getByLabelText('Approved template'), { target: { value: 'ready|en_US' } });
  expect((view.getByText('Send template') as HTMLButtonElement).disabled).toBe(false);
  fireEvent.change(number, { target: { value: '+12025550119' } });
  expect((view.getByText('Send template') as HTMLButtonElement).disabled).toBe(true);
  expect(mockFetch).not.toHaveBeenCalled();
});

it('treats a missing template receipt as unknown and requires a fresh selection', async () => {
  mockFetch.mockResolvedValueOnce(Response.json({ conversationId: 'Ann' }));
  const view = render(React.createElement(MessagesV2));
  fireEvent.click(view.getByText('Ann'));
  fireEvent.change(view.getByLabelText('Approved template'), { target: { value: 'ready|en_US' } });
  await act(async () => { fireEvent.click(view.getByText('Send template')); });
  expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/confirm/), 'warning');
  expect((view.getByText('Send template') as HTMLButtonElement).disabled).toBe(true);
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
