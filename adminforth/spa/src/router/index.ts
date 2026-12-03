import { createRouter, createWebHistory } from 'vue-router';
import ResourceParent from '@/views/ResourceParent.vue';
import PageNotFound from '@/views/PageNotFound.vue';

/* IMPORTANT:ADMINFORTH ROUTES IMPORTS */

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      /* IMPORTANT:ADMINFORTH LOGIN PAGE START */
      component: () => import('@/views/LoginView.vue'),
      meta: {
        title: 'Login',
      },
      /* IMPORTANT:ADMINFORTH LOGIN PAGE END */
      beforeEnter: (to) => {
        if (localStorage.getItem('isAuthorized') === 'true') {
          return to.query.next ? to.query.next.toString() : { name: 'home' };
        }
      }
    },
    {
      path: '/resource/:resourceId',
      component: ResourceParent,
      name: 'resource',
      children: [
        {
          path: '',
          component: () => import('@/views/ListView.vue'),
          name: 'resource-list',
          meta: { title: 'list',type: 'list' }
        },
        {
          path: 'show/:primaryKey',
          component: () => import('@/views/ShowView.vue'),
          name: 'resource-show',
          meta: { title: 'show', type: 'show'}

        },
        {
          path: 'edit/:primaryKey',
          component: () => import('@/views/EditView.vue'),
          name: 'resource-edit',
          meta: { title: 'edit', type: 'edit'}
        },
        {
          path: 'create',
          component: () => import('@/views/CreateView.vue'),
          name: 'resource-create',
          meta: { title: 'create', type: 'create'}

        },
      ]
    },
    {
      path: '/settings/:page?',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
      meta: { 
        title: 'Settings', 
      },
    },
    /* IMPORTANT:ADMINFORTH ROUTES */
    { path: "/:pathMatch(.*)*", component: PageNotFound },
  ]
})

const robotsMeta = document.createElement('meta');
robotsMeta.name = 'robots';
robotsMeta.content = 'noindex';

router.afterEach((to) => {
  if (to.meta.hideFromSearchEngines) {
    document.head.appendChild(robotsMeta);
  } else {
    robotsMeta.remove();
  }
});

export default router
