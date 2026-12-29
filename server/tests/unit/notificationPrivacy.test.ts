import { expect, it, vi } from 'vitest';
import { notifyAfterCommit, notificationFailure } from '../../src/notifications/afterCommit.js';
import { logger } from '../../src/utils/logger.js';

it('retains transport category without logging recipient data or provider response text',async()=>{
  const error=Object.assign(new Error('Rejected fictional-recipient@example.test'),{
    code:'EENVELOPE',responseCode:550,response:'SMTP private response',
  });
  expect(notificationFailure(error)).toEqual({category:'EENVELOPE',responseCode:550});
  expect(notificationFailure({code:'fictional-recipient@example.test',responseCode:1}))
    .toEqual({category:'NOTIFICATION_FAILED'});
  const logged=vi.spyOn(logger,'error').mockImplementation(()=>undefined);
  try{
    await notifyAfterCommit('synthetic event','synthetic record',async()=>{throw error;});
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith('Post-commit notification failed',{
      event:'synthetic event',recordId:'synthetic record',category:'EENVELOPE',responseCode:550,
    });
  }finally{logged.mockRestore();}
});
