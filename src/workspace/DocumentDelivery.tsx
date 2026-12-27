import {toast} from 'sonner';
import { FormFields, useCommand, useText, useWorkspace } from './ui';

export function DocumentDelivery({path}:{path:string}) {
  const t=useText();
  const command=useCommand();
  const capability=useWorkspace<{documentDelivery:boolean}>('/capabilities');
  if(!capability.data?.documentDelivery)return null;
  return <details className="my-3"><summary className="cursor-pointer">{t('Queue delivery of this document','এই নথিটি পাঠানোর জন্য তালিকাভুক্ত করুন')}</summary>
    <p className="my-2 text-sm text-muted-foreground">{t('Verify the intended recipient and their recorded contact before sharing the PDF.',
      'PDF ভাগ করার আগে সঠিক প্রাপক ও সংরক্ষিত যোগাযোগ যাচাই করুন।')}</p>
    <FormFields key={path} busy={command.busy} submit={t('Queue private PDF','ব্যক্তিগত PDF তালিকাভুক্ত করুন')} fields={[
      {name:'channel',label:t('Delivery channel','পাঠানোর মাধ্যম'),required:true,options:[{value:'email',label:t('Email','ইমেইল')},{value:'whatsapp',label:'WhatsApp'}]},
      {name:'verifiedRecipient',label:t('Recipient verified','প্রাপক যাচাই করা হয়েছে'),required:true,
        options:[{value:'yes',label:t('I verified the recipient and contact','আমি প্রাপক ও যোগাযোগ যাচাই করেছি')}]},
    ]} run={async ({channel,verifiedRecipient},form)=>{
      const result=await command.run<{status:string}>('post',path+'/delivery',{channel,verifiedRecipient:verifiedRecipient==='yes'});
      if(result){
        toast.success(result.status==='queued'?t('Document queued','নথি তালিকাভুক্ত হয়েছে'):t('A request already exists. See delivery history.','একটি আবেদন আছে। পাঠানোর ইতিহাস দেখুন।'));
        form.reset();
      }
    }}/>
  </details>;
}
