import { ref } from 'vue';
import { defineStore } from 'pinia';
import { callAdminForthApi } from '@/utils';
import { useCoreStore } from './core';
import router from '@/router';
import adminforth from '@/adminforth';
import { i18nInstance } from '@/i18n';
import { reconnect } from '@/websocket';


export const useUserStore = defineStore('user', () => {
    const isAuthorized = ref(false);

    function authorize() {
        // syncing isAuthorized allows us to use navigation guards without waiting for user api response
        isAuthorized.value = true;
        localStorage.setItem('isAuthorized', 'true');
    }

    function unauthorize() {
        isAuthorized.value = false;
        localStorage.setItem('isAuthorized', 'false');
    }

    async function finishLogin() {
        const coreStore = useCoreStore();
        authorize();
        reconnect();
        // if next param in route, redirect to it
        if (router.currentRoute.value.query.next) {
            await router.push(router.currentRoute.value.query.next.toString());
        } else {
            await router.push('/');
        }
        await router.isReady();
        await coreStore.fetchMenuAndResource();
    }

    /** @returns false when the server did not close the session and the user is still signed in */
    async function logout(): Promise<boolean> {
        const coreStore = useCoreStore();
        const t = i18nInstance?.global.t || ((s: string) => s);

        const resp = await callAdminForthApi({
          path: '/logout',
          method: 'POST',
          silentError: true,
        });
        if (!resp?.ok) {
          adminforth.alert({ message: t('Sign out failed, you are still signed in. Please try again'), variant: 'danger' });
          return false;
        }
        reconnect();
        coreStore.resetAdminUser();
        coreStore.resetResource();
        unauthorize();
        return true;
      }

    // async function checkAuth( skipApiCall = false){
    //      console.log('checkAuth', isAuthorized.value, skipApiCall)
    //     if(isAuthorized.value) {
    //         return true}
    //     else {
    //         if(skipApiCall) return false;
    //         const resp = await callAdminForthApi({
    //             path: '/check_auth',
    //             method: 'POST',
    //         });
    //         if (resp.status !== 401) {
    //             authorize();
    //             return true;
    //         }
    //         else {
    //             unauthorize();
    //             return false;}
    //     }
        
    // }

    return {
        isAuthorized,
        authorize,
        unauthorize,
        logout,
        finishLogin
    }

});        