import Theme from 'vitepress/theme'
import ProductHome from './ProductHome.vue'
import Shot from './Shot.vue'
import Downloads from './Downloads.vue'
import './theme.css'
export default {
  extends: Theme,
  enhanceApp({app}) {
    app.component('ProductHome', ProductHome)
    app.component('Shot', Shot)
    app.component('Downloads', Downloads)
  }
}
