import { auth as english } from '../en/auth';
import type { MessageShape } from '@/i18n/message-types';

export const auth = {
  brand: {
    eyebrow: '力量训练',
    title: '记录你的器械训练。',
    body: '记下每组训练，给组间休息计时，查看下一个要用的器械。对比每次训练的重量和次数，想做有氧时也能随时添加。',
    note: 'Repnotch 免费开源，支持部署在自己的服务器上。',
  },
  login: {
    title: '登录',
    description: '继续上次的训练。',
    submit: '登录',
    submitting: '正在登录...',
    demoTitle: '演示账户',
    demoSubmit: '使用演示账户登录',
    noAccount: '还没有账户？',
    createAccount: '立即注册',
    error: '登录失败。',
  },
  signup: {
    title: '创建账户',
    description: '保存每组记录，查看训练进展。',
    submit: '创建账户',
    submitting: '正在创建账户...',
    hasAccount: '已有账户？',
    signIn: '登录',
    error: '注册失败。',
  },
  logout: '退出登录',
  logoutFailed: '退出登录失败。你目前仍处于登录状态，请重试。',
  validation: {
    invalidEmail: '邮箱格式不正确',
    nameRequired: '请输入姓名',
    passwordRequired: '请输入密码',
    passwordMin: '密码至少需要 8 个字符',
  },
} satisfies MessageShape<typeof english>;
