import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createTestAdmin, createTestCampaign, validAppointmentPayload } from '../helpers/factories.js';

describe('appointment campaign isolation', () => {
  it('scopes all record routes to the selected campaign and preserves valid operations', async () => {
    const app = createApp();
    const first = await createTestCampaign({ slug: 'first-campaign' });
    const second = await createTestCampaign({ slug: 'second-campaign' });
    const staff = await createTestAdmin();
    const login = await request(app).post('/api/admin/auth/login')
      .send({ email: staff.email, password: staff.password }).expect(200);
    const auth = `Bearer ${login.body.data.accessToken}`;
    const created = await request(app).post(`/api/public/campaigns/${first.slug}/appointments`)
      .send(validAppointmentPayload({ appointmentDate: first.dates[0] })).expect(201);
    const id = created.body.data.id;
    const wrong = `/api/admin/campaigns/${second.slug}/appointments/${id}`;
    const correct = `/api/admin/campaigns/${first.slug}/appointments/${id}`;
    await request(app).get(wrong).set('Authorization', auth).expect(404);
    await request(app).patch(`${wrong}/notes`).set('Authorization', auth).send({ notes: 'Wrong campaign' }).expect(404);
    await request(app).patch(`${wrong}/status`).set('Authorization', auth).send({ bookingStatus: 'Cancelled' }).expect(404);
    await request(app).patch(`${wrong}/verify-payment`).set('Authorization', auth).expect(404);
    await request(app).patch(`${wrong}/reject-payment`).set('Authorization', auth).send({}).expect(404);
    await request(app).get(`${wrong}/ticket.pdf`).set('Authorization', auth).expect(404);
    await request(app).delete(wrong).set('Authorization', auth).expect(404);

    const original = await request(app).get(correct).set('Authorization', auth).expect(200);
    expect(original.body.data.bookingStatus).toBe('Pending');
    expect(original.body.data.notes).toBe('');
    const notes = await request(app).patch(`${correct}/notes`).set('Authorization', auth)
      .send({ notes: 'Correct campaign' }).expect(200);
    expect(notes.body.data.notes).toBe('Correct campaign');
    await request(app).patch(`${correct}/verify-payment`).set('Authorization', auth).expect(200);
    await request(app).get(`${correct}/ticket.pdf`).set('Authorization', auth).expect('Content-Type', /application\/pdf/).expect(200);
    await request(app).patch(`${correct}/status`).set('Authorization', auth).send({ bookingStatus: 'Completed' }).expect(200);
    await request(app).delete(correct).set('Authorization', auth).expect(200);
    await request(app).get(correct).set('Authorization', auth).expect(404);
  });
});
