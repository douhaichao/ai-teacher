// Loaded only by the isolated Node test runner. Never use a deployment service.
Object.assign(process.env, {
  TEACHER_PUBLIC: '0',
  TEACHER_ORIGIN: 'https://study.invalid',
  TEACHER_PAYMENT_URL: 'https://pay.invalid/create',
  TEACHER_PAYMENT_HOST: 'pay.invalid',
  TEACHER_OPERATOR: 'Fixture',
  TEACHER_CONTACT: 'help@study.invalid'
})
