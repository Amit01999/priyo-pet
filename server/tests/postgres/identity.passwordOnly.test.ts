import {randomBytes} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {expect,it} from 'vitest';
import {createIdentityFixture,requireSession} from './identityFixture.js';
import {createIdentityService} from '../../src/db/postgres/identity/service.js';

it('caps staff sign-in across rotation, preserves customer sessions and checks revocation',async()=>{
  const f=await createIdentityFixture();
  try {
    const password=randomBytes(16).toString('hex'),hash=await bcrypt.hash(password,4);
    const staff=await f.legacy({realm:'staff',role:'superadmin',hash});
    const customer=await f.legacy({hash});
    const policy={workspaceStaff:true,passwordOnlyStaff:true};
    const auth=createIdentityService(f.repository,f.settings,policy);
    const login=async()=>requireSession(await auth.login('staff',staff.email,password));
    const s=await login();
    const c=requireSession(await auth.login('customer',customer.email,password));
    f.time.now+=7*86400000-2000;
    const r=await auth.refresh('staff',s.refreshToken);
    expect(r.refreshLifetimeMs).toBe(2000);
    await auth.authenticate('staff',r.accessToken);
    f.time.now+=2000;
    await expect(auth.authenticate('staff',r.accessToken)).rejects.toMatchObject({statusCode:401});
    await expect(auth.refresh('staff',r.refreshToken)).rejects.toMatchObject({statusCode:401});
    await auth.refresh('customer',c.refreshToken);
    const fresh=await login();
    await auth.invalidateSessions({realm:'staff',publicId:staff.publicId});
    await expect(auth.authenticate('staff',fresh.accessToken)).rejects.toMatchObject({statusCode:401});
    const short=createIdentityService(f.repository,{...f.settings,refreshMs:30000},policy);
    const temp=requireSession(await short.login('staff',staff.email,password));
    f.time.now+=30000;
    await expect(short.refresh('staff',temp.refreshToken)).rejects.toMatchObject({statusCode:401});
  }finally{await f.dispose();}
});
