import { pngImage, svgImage } from './helpers/images.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  loginAs,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Staff (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  const createStaff = (body: object, as: SessionBody = owner) =>
    t.http().post('/v1/staff').set(bearer(as)).send(body);

  describe('inviting', () => {
    it('creates an unusable account, mails the invite, and lets the invitee set a password', async () => {
      const created = await createStaff({
        name: 'Noa Artist',
        email: 'Noa@Studio.test',
      }).expect(201);
      expect(created.body).toMatchObject({
        emailSent: true,
        staff: {
          email: 'noa@studio.test',
          role: 'staff',
          invitePending: true,
          active: true,
        },
      });

      const mail = t.mail.assertSent({ to: 'noa@studio.test' });
      expect(mail.html).toContain('dir="rtl"');
      const token = mail.link('invite').searchParams.get('token');
      expect(created.body.inviteUrl).toContain(String(token));

      // Not usable before acceptance, whatever the password.
      await t
        .http()
        .post('/v1/auth/login')
        .send({ email: 'noa@studio.test', password: 'anything-at-all' })
        .expect(401);

      expect(
        (
          await t
            .http()
            .post('/v1/auth/invite/verify')
            .send({ token })
            .expect(200)
        ).body,
      ).toMatchObject({ valid: true, staff: { email: 'noa@studio.test' } });
      const accepted = await t
        .http()
        .post('/v1/auth/invite/accept')
        .send({ token, password: 'noa-password-1', phone: '0501112223' })
        .expect(201);
      expect(accepted.body.staff).toMatchObject({
        role: 'staff',
        phone: '0501112223',
      });

      const verdict = await t
        .http()
        .post('/v1/auth/invite/verify')
        .send({ token })
        .expect(200);
      expect(verdict.body).toEqual({ valid: false, reason: 'not_found' });
      const list = await t
        .http()
        .get('/v1/staff')
        .set(bearer(owner))
        .expect(200);
      expect(
        list.body.find((s: { email: string }) => s.email === 'noa@studio.test'),
      ).toMatchObject({ invitePending: false, inviteExpiresAt: null });
      await loginAs(t, 'noa@studio.test', 'noa-password-1');
    });

    it('rejects an expired invite and lets an admin send a fresh link, which replaces the old one', async () => {
      const created = await createStaff({
        name: 'Noa Artist',
        email: 'noa@studio.test',
      }).expect(201);
      const oldToken = new URL(created.body.inviteUrl).searchParams.get(
        'token',
      );
      await t.prisma.staff.updateMany({
        where: { email: 'noa@studio.test' },
        data: { inviteTokenExpiresAt: new Date(Date.now() - 1000) },
      });
      expect(
        (
          await t
            .http()
            .post('/v1/auth/invite/verify')
            .send({ token: oldToken })
            .expect(200)
        ).body.reason,
      ).toBe('expired');
      await t
        .http()
        .post('/v1/auth/invite/accept')
        .send({
          token: oldToken,
          password: 'noa-password-1',
          phone: '0501112223',
        })
        .expect(410);

      const resent = await t
        .http()
        .post(`/v1/staff/${created.body.staff.id}/invite`)
        .set(bearer(owner))
        .expect(200);
      const newToken = new URL(resent.body.inviteUrl).searchParams.get('token');
      expect(newToken).not.toBe(oldToken);
      expect(
        (
          await t
            .http()
            .post('/v1/auth/invite/verify')
            .send({ token: oldToken })
            .expect(200)
        ).body.valid,
      ).toBe(false);
      await t
        .http()
        .post('/v1/auth/invite/accept')
        .send({
          token: newToken,
          password: 'noa-password-1',
          phone: '0501112223',
        })
        .expect(201);
    });

    it('does not resend an invite that was already accepted', async () => {
      const noa = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      const res = await t
        .http()
        .post(`/v1/staff/${noa.staff.id}/invite`)
        .set(bearer(owner))
        .expect(409);
      expect(res.body.code).toBe('invite_not_pending');
    });

    it('refuses a duplicate email in any letter case', async () => {
      await createStaff({
        name: 'Noa Artist',
        email: 'noa@studio.test',
      }).expect(201);
      expect(
        (
          await createStaff({
            name: 'Other Noa',
            email: 'NOA@studio.test',
          }).expect(409)
        ).body.code,
      ).toBe('email_taken');
    });

    it('still creates the account when mail delivery fails, and reports it', async () => {
      // The mailer retries a failed send, so every attempt has to fail for delivery to fail.
      for (let attempt = 0; attempt < 3; attempt++)
        t.mail.failNext(new Error('smtp down'));
      const res = await createStaff({
        name: 'Noa Artist',
        email: 'noa@studio.test',
      }).expect(201);
      expect(res.body.emailSent).toBe(false);
      expect(res.body.inviteUrl).toContain('/invite?token=');
    });
  });

  describe('authorization', () => {
    it('lets only admins create, set passwords and delete', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      const target = artist.staff.id;
      await createStaff(
        { name: 'Third Person', email: 'third@studio.test' },
        artist,
      ).expect(403);
      await t
        .http()
        .put(`/v1/staff/${owner.staff.id}/password`)
        .set(bearer(artist))
        .send({ password: 'hijacked-password' })
        .expect(403);
      await t
        .http()
        .delete(`/v1/staff/${owner.staff.id}`)
        .set(bearer(artist))
        .expect(403);
      await t
        .http()
        .post(`/v1/staff/${target}/invite`)
        .set(bearer(artist))
        .expect(403);
    });

    it('lets members edit themselves but not their role, status or anyone else', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      const own = await t
        .http()
        .patch(`/v1/staff/${artist.staff.id}`)
        .set(bearer(artist))
        .send({ bio: ' Fine line work ', portfolioUrl: 'instagram.com/noa' })
        .expect(200);
      expect(own.body).toMatchObject({
        bio: 'Fine line work',
        portfolioUrl: 'https://instagram.com/noa',
      });
      await t
        .http()
        .patch(`/v1/staff/${artist.staff.id}`)
        .set(bearer(artist))
        .send({ role: 'owner' })
        .expect(403);
      await t
        .http()
        .patch(`/v1/staff/${artist.staff.id}`)
        .set(bearer(artist))
        .send({ active: false })
        .expect(403);
      await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(artist))
        .send({ bio: 'defaced' })
        .expect(403);
    });

    it('keeps the portfolio link required: it can be replaced, never cleared', async () => {
      await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({ portfolioUrl: 'instagram.com/noa' })
        .expect(200);
      expect(
        (
          await t
            .http()
            .patch(`/v1/staff/${owner.staff.id}`)
            .set(bearer(owner))
            .send({ portfolioUrl: '' })
            .expect(400)
        ).body.errors[0].path,
      ).toBe('portfolioUrl');
      await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({ portfolioUrl: null })
        .expect(400);
      expect(
        (
          await t
            .http()
            .get(`/v1/staff/${owner.staff.id}`)
            .set(bearer(owner))
            .expect(200)
        ).body.portfolioUrl,
      ).toBe('https://instagram.com/noa');
    });

    it('validates working hours', async () => {
      const bad = await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({
          workHours: [{ dayOfWeek: 1, startTime: '18:00', endTime: '10:00' }],
        })
        .expect(400);
      expect(bad.body.errors[0].path).toBe('workHours.0.endTime');
      const ok = await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({
          workHours: [{ dayOfWeek: 1, startTime: '10:00', endTime: '18:00' }],
        })
        .expect(200);
      expect(ok.body.workHours).toEqual([
        { dayOfWeek: 1, startTime: '10:00', endTime: '18:00' },
      ]);
    });
  });

  describe('the studio keeps an active owner', () => {
    it('refuses to demote, deactivate or delete the only owner', async () => {
      const demote = await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({ role: 'admin' })
        .expect(409);
      expect(demote.body.code).toBe('last_owner');
      await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .send({ active: false })
        .expect(409);
      await t
        .http()
        .delete(`/v1/staff/${owner.staff.id}`)
        .set(bearer(owner))
        .expect(409);
    });

    it('allows leaving once a second owner exists', async () => {
      const second = await addMember(t, owner, {
        name: 'Second Owner',
        email: 'second@studio.test',
        role: 'owner',
      });
      await t
        .http()
        .patch(`/v1/staff/${owner.staff.id}`)
        .set(bearer(second))
        .send({ role: 'admin' })
        .expect(200);
      // second is now the only owner.
      await t
        .http()
        .delete(`/v1/staff/${second.staff.id}`)
        .set(bearer(owner))
        .expect(409);
    });

    it('lets only one of two simultaneous demotions of the last two owners through', async () => {
      const second = await addMember(t, owner, {
        name: 'Second Owner',
        email: 'second@studio.test',
        role: 'owner',
      });
      const results = await Promise.all([
        t
          .http()
          .patch(`/v1/staff/${owner.staff.id}`)
          .set(bearer(second))
          .send({ role: 'staff' }),
        t
          .http()
          .patch(`/v1/staff/${second.staff.id}`)
          .set(bearer(owner))
          .send({ role: 'staff' }),
      ]);
      // The loser is refused either by the owner check (409) or because it was already demoted (403).
      const [won, lost] = results.map((r) => r.status).sort();
      expect(won).toBe(200);
      expect([403, 409]).toContain(lost);
      expect(
        await t.prisma.staff.count({ where: { role: 'owner', active: true } }),
      ).toBe(1);
    });
  });

  describe('avatar', () => {
    const upload = (id: string, as: SessionBody, file = pngImage(1)) =>
      t
        .http()
        .put(`/v1/staff/${id}/avatar`)
        .set(bearer(as))
        .attach('file', file, 'me.png');

    it('lets members set their own picture and admins anyone’s, and nobody else’s', async () => {
      const noa = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      const avi = await addMember(t, owner, {
        name: 'Avi Artist',
        email: 'avi@studio.test',
      });
      const own = await upload(noa.staff.id, noa).expect(200);
      expect(own.body.avatarUrl).toMatch(
        /^https:\/\/storage\.test\/avatars\/[0-9a-f]{32}\.png/,
      );
      await upload(noa.staff.id, avi).expect(403);
      await upload(noa.staff.id, owner, pngImage(2)).expect(200);
      // Replaced, not accumulated.
      expect(t.storage.objects.size).toBe(1);
      const list = await t
        .http()
        .get('/v1/staff')
        .set(bearer(owner))
        .expect(200);
      expect(
        list.body.find((s: { id: string }) => s.id === noa.staff.id).avatarUrl,
      ).not.toBeNull();
      expect(
        list.body.find((s: { id: string }) => s.id === avi.staff.id).avatarUrl,
      ).toBeNull();
    });

    it('rejects files that are not PNG, JPEG or WebP, and removes a picture on request', async () => {
      await upload(owner.staff.id, owner, svgImage()).expect(415);
      await upload(owner.staff.id, owner).expect(200);
      const removed = await t
        .http()
        .delete(`/v1/staff/${owner.staff.id}/avatar`)
        .set(bearer(owner))
        .expect(200);
      expect(removed.body.avatarUrl).toBeNull();
      expect(t.storage.objects.size).toBe(0);
      await upload('nobody', owner).expect(404);
    });

    it('removes the picture file when the member is deleted', async () => {
      const noa = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      await upload(noa.staff.id, noa).expect(200);
      await t
        .http()
        .delete(`/v1/staff/${noa.staff.id}`)
        .set(bearer(owner))
        .expect(204);
      expect(t.storage.objects.size).toBe(0);
    });
  });

  describe('lifecycle', () => {
    it('ends a member’s sessions when they are deactivated or their password is set', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      await t
        .http()
        .patch(`/v1/staff/${artist.staff.id}`)
        .set(bearer(owner))
        .send({ active: false })
        .expect(200);
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: artist.refreshToken })
        .expect(401);
      await t
        .http()
        .post('/v1/auth/login')
        .send({ email: 'noa@studio.test', password: 'member-password-1' })
        .expect(401);

      await t
        .http()
        .patch(`/v1/staff/${artist.staff.id}`)
        .set(bearer(owner))
        .send({ active: true })
        .expect(200);
      await t
        .http()
        .put(`/v1/staff/${artist.staff.id}/password`)
        .set(bearer(owner))
        .send({ password: 'set-by-admin-1' })
        .expect(204);
      await loginAs(t, 'noa@studio.test', 'set-by-admin-1');
    });

    it('keeps a deactivated member’s old sessions ended after they are reactivated', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      for (const active of [false, true])
        await t
          .http()
          .patch(`/v1/staff/${artist.staff.id}`)
          .set(bearer(owner))
          .send({ active })
          .expect(200);
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: artist.refreshToken })
        .expect(401);
    });

    it('ends a member’s old sessions when an admin sets their password', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      await t
        .http()
        .put(`/v1/staff/${artist.staff.id}/password`)
        .set(bearer(owner))
        .send({ password: 'set-by-admin-1' })
        .expect(204);
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: artist.refreshToken })
        .expect(401);
    });

    it('deletes a member and records who did it', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      await t
        .http()
        .delete(`/v1/staff/${artist.staff.id}`)
        .set(bearer(owner))
        .expect(204);
      await t
        .http()
        .get(`/v1/staff/${artist.staff.id}`)
        .set(bearer(owner))
        .expect(404);
      const log = await t.prisma.deletionLog.findFirstOrThrow({
        where: { targetId: artist.staff.id },
      });
      expect(log).toMatchObject({
        targetCollection: 'staff',
        label: 'Noa Artist',
        actorId: owner.staff.id,
      });
    });

    it('lists members by name', async () => {
      await addMember(t, owner, {
        name: 'Avi Artist',
        email: 'avi@studio.test',
      });
      const res = await t
        .http()
        .get('/v1/staff')
        .set(bearer(owner))
        .expect(200);
      expect(res.body.map((s: { name: string }) => s.name)).toEqual([
        'Avi Artist',
        'Dana Owner',
      ]);
    });
  });
});
