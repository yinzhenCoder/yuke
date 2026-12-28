import {defineConfig} from 'vitepress'
const guide=[
  {text:'安装与首次使用',link:'/guide/start'},
  {text:'桌面通知与悬浮窗',link:'/guide/alerts'},
  {text:'重置日志与额度记录',link:'/guide/history'},
  {text:'一次性对话预设',link:'/guide/presets'},
  {text:'公告来源与隐私',link:'/guide/sources'},
  {text:'常见问题',link:'/guide/faq'}
]
export default defineConfig({
  lang:'zh-CN',
  title:'蹬了么',
  description:'Codex 与 Claude Code 官方额外额度重置的桌面提醒工具。了解通知、悬浮倒计时、重置日志与一次性对话预设。',
  appearance:{initialValue:'light'},
  head:[['link',{rel:'icon',href:'/dengleme.svg'}]],
  themeConfig:{
    socialLinks:[{icon:'github',link:'https://github.com/yinzhenCoder/yuke'}],
    logo:'/dengleme.svg',siteTitle:'蹬了么',
    nav:[
      {text:'产品功能',link:'/',activeMatch:'^/$'},
      {text:'使用指南',link:'/guide/start',activeMatch:'^/guide/(?!faq)'},
      {text:'常见问题',link:'/guide/faq'}
    ],
    sidebar:{'/guide/':[{text:'使用指南',items:guide.slice(0,4)},{text:'了解更多',items:guide.slice(4)}]},
    outline:{label:'本页目录',level:2},
    search:{provider:'local',options:{translations:{
      button:{buttonText:'搜索说明',buttonAriaLabel:'搜索说明'},
      modal:{noResultsText:'没有找到相关说明',resetButtonTitle:'清空',displayDetails:'显示详情',backButtonTitle:'返回',
        footer:{selectText:'选择',navigateText:'切换',closeText:'关闭'}}
    },miniSearch:{options:{
      tokenize:(s)=>s.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]/g)||[]
    },searchOptions:{combineWith:'AND'}}}},
    docFooter:{prev:'上一篇',next:'下一篇'},sidebarMenuLabel:'目录',returnToTopLabel:'回到顶部',
    darkModeSwitchLabel:'外观',lightModeSwitchTitle:'切换浅色',darkModeSwitchTitle:'切换深色',
    notFound:{title:'没有找到这个页面',quote:'可以从使用指南重新开始。',linkText:'返回首页',linkLabel:'返回首页'}
  }
})
