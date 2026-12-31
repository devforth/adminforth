<template>
  <div class="relative flex items-center justify-center min-h-screen bg-lightHtml dark:bg-darkHtml w-full h-screen"
    :style="coreStore.config?.loginBackgroundImage && backgroundPosition === 'over' ? {
      'background-image': 'url(' + loadFile(coreStore.config?.loginBackgroundImage) + ')',
      'background-size': 'cover',
      'background-position': 'center',
      'background-blend-mode': coreStore.config?.removeBackgroundBlendMode ? 'normal' : 'darken',
      'background-color': 'rgba(0, 0, 0, 0)',
    }: {}"
  >
    
    <img v-if="!oauthRedirecting && coreStore.config?.loginBackgroundImage && backgroundPosition !== 'over'"
      :src="loadFile(coreStore.config?.loginBackgroundImage)"
      class="position-absolute top-0 left-0 h-screen object-cover w-0"
      :class="{
        '1/2': 'md:w-1/2',
        '1/3': 'md:w-1/3',
        '2/3': 'md:w-2/3',
        '3/4': 'md:w-3/4',  
        '2/5': 'md:w-2/5',
        '3/5': 'md:w-3/5',
      }[backgroundPosition]"
    />

    <div v-if="oauthRedirecting">
      <Spinner class="w-10 h-10" />
    </div>

    <!-- Main modal -->
    <div id="authentication-modal" tabindex="-1" 
      v-show="!oauthRedirecting"
      class="af-login-modal overflow-y-auto flex flex-grow
      overflow-x-hidden z-50 min-w-[350px]  justify-center items-center md:inset-0 h-[calc(100%-1rem)] max-h-full">
        <div class="relative p-4 w-full max-h-full max-w-[400px]">
            <!-- dropdowns of the injections (the language select) open past the card edge;
                 the card has no footer whose corners the panel would have to clip -->
            <DialogPanel
              class="af-login-popup af-login-modal-content max-w-none overflow-visible bg-lightLoginViewBackground dark:bg-darkLoginViewBackground"
              :error="error"
              :classes="{
                header: 'af-login-modal-header',
                body: 'af-login-modal-body',
              }"
            >
                <template #title>
                    <template v-if="coreStore?.config?.loginPageInjections?.panelHeader.length  && coreStore?.config?.loginPageInjections?.panelHeader.length > 0">
                      <component 
                        v-for="(c, index) in coreStore?.config?.loginPageInjections?.panelHeader || []"
                        :key="index"
                        :is="getCustomComponent(formatComponent(c))"
                        :meta="formatComponent(c).meta"
                        @update:setLoginParam="setLoginParam"
                      />
                    </template>
                    <p v-else class="text-lg leading-6 font-semibold text-lightLoginViewTextColor dark:text-darkLoginViewTextColor">
                      {{ $t('Sign in to') }} {{ coreStore.config?.brandName }}
                    </p>
                </template>
                <form class="space-y-4" @submit.prevent>
                        <div>
                            <label for="username" class="block mb-2 text-sm font-medium text-lightLoginViewTextColor dark:text-darkLoginViewTextColor">{{ $t('Your') }} {{ coreStore.config?.usernameFieldName?.toLowerCase() }}</label>
                            <Input 
                              v-model="username"
                              autocomplete="username"  
                              type="text" 
                              name="username" 
                              id="username" 
                              ref="usernameInput"
                              @keydown.enter.prevent="password && !disableLoginButton ? login() : passwordInput?.focus()"
                              class="w-full"
                              placeholder="name@company.com" required />
                        </div>
                        <div class="">
                            <label for="password" class="block mb-2 text-sm font-medium text-lightLoginViewTextColor dark:text-darkLoginViewTextColor">{{ $t('Your password') }}</label>
                            <Input 
                              v-model="password"
                              ref="passwordInput"
                              autocomplete="current-password"
                              @keydown.enter.stop="login"
                              type="password" passwordToggle name="password" id="password" placeholder="••••••••" class="w-full" required />
                        </div>

                        <div v-if="coreStore?.config?.rememberMeDuration" 
                            class="flex items-start mb-5"
                            :title="$t(`Stay logged in for {days}`, {days: coreStore.config.rememberMeDuration})"
                        >
                          <Checkbox v-model="rememberMeValue" class="mr-2">
                            {{ $t('Remember me') }}
                          </Checkbox>
                          
                        </div>
                        
                        <component 
                          v-for="(c, index) in coreStore?.config?.loginPageInjections?.underInputs || []"
                          :key="`under-inputs-${index}`"
                          :is="getCustomComponent(formatComponent(c))"
                          :meta="formatComponent(c).meta"
                          :failedLoginAttempts="failedLoginAttempts"
                          @update:disableLoginButton="setDisableLoginButton(`under-inputs-${index}`, $event)"
                          @update:setLoginParam="setLoginParam"
                        />
                        
                        <div v-if="coreStore.config?.loginPromptHTML"
                          class="flex items-center p-4 mb-4 text-sm text-lightLoginViewPromptText rounded-lg bg-lightLoginViewPromptBackground dark:bg-darkLoginViewPromptBackground dark:text-darkLoginViewPromptText" role="alert"
                        >
                          <IconInfo class="flex-shrink-0 w-4 h-4 me-3" />
                          <span class="sr-only">{{ $t('Info') }}</span>
                          <div v-html="coreStore.config?.loginPromptHTML"></div>
                        </div>
                        <Button @click="login" :loader="inProgress" :disabled="inProgress || disableLoginButton" class="w-full">
                          {{ $t('Login to your account') }}
                        </Button>
                        <component 
                          v-for="(c, index) in coreStore?.config?.loginPageInjections?.underLoginButton || []"
                          :key="`under-login-button-${index}`"
                          :is="getCustomComponent(formatComponent(c))"
                          :meta="formatComponent(c).meta"
                          :failedLoginAttempts="failedLoginAttempts"
                          @update:disableLoginButton="setDisableLoginButton(`under-login-button-${index}`, $event)"
                          @update:setLoginParam="setLoginParam"
                          @update:oauthRedirecting="oauthRedirecting = $event"
                        />
                </form>
            </DialogPanel>
        </div>
    </div> 

  </div>
</template>


<script setup lang="ts">

import { getCustomComponent, formatComponent } from '@/utils';
import { onMounted, ref, computed } from 'vue';
import { useCoreStore } from '@/stores/core';
import { useUserStore } from '@/stores/user';
import { IconInfo } from '@iconify-prerendered/vue-lucide';
import { callAdminForthApi, loadFile } from '@/utils';
import { useRouter, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Button, Checkbox, DialogPanel, Input, Spinner } from '@/afcl';

const passwordInput = ref<InstanceType<typeof Input> | null>(null);
const usernameInput = ref<InstanceType<typeof Input> | null>(null);
const rememberMeValue= ref(false);
const username = ref('');
const password = ref('');
const loginParams = new Map<string, unknown>();

const router = useRouter();
const route = useRoute();
const { t } = useI18n();
const oauthRedirecting = ref<boolean>('start_oauth' in route.query && route.query.start_oauth !== '');
const inProgress = ref<boolean>(false);
const isSuccess = ref<boolean>(false);
const coreStore = useCoreStore();
const user = useUserStore();


const error = ref<string | null>(null);
// injections which keep the login button disabled
const loginButtonDisabledBy = ref(new Set<string>());
const disableLoginButton = computed(() => loginButtonDisabledBy.value.size > 0);
// login page injections (e.g. captcha widget) use it to know that attempt was rejected and they have to refresh themselves
const failedLoginAttempts = ref(0);

const backgroundPosition = computed(() => {
  return coreStore.config?.loginBackgroundPosition || '1/2';
});


onMounted(async () => {
  coreStore.getLoginFormConfig();
    if (coreStore.config?.demoCredentials) {
      const [demoUsername, demoPassword] = coreStore.config.demoCredentials.split(':');
      username.value = demoUsername;
      password.value = demoPassword;
    }
    usernameInput.value?.focus();
});


async function login() {
  if (inProgress.value || isSuccess.value) {
    return;
  }
  if (disableLoginButton.value) {
    error.value = t('Please complete all steps before signing in');
    failedLoginAttempts.value++;
    return;
  }
  inProgress.value = true;
  const resp = await callAdminForthApi({
    path: '/login',
    method: 'POST',
    body: {
      ...Object.fromEntries(loginParams),
      username: username.value,
      password: password.value,
      rememberMe: rememberMeValue.value,
    }
  });
  if (!resp) { inProgress.value = false; return; }
  if (resp.error) {
      error.value = resp.error;
      failedLoginAttempts.value++;
  } else if (resp.redirectTo) {
    error.value = null;
    isSuccess.value = true;
    user.authorize();
    await coreStore.fetchMenuAndResource();
    router.push(resp.redirectTo);
  } else {
    error.value = null;
    isSuccess.value = true;
    await user.finishLogin();
  }
  inProgress.value = false;

}

function setDisableLoginButton(injection: string, value: boolean) {
  loginButtonDisabledBy.value[value ? 'add' : 'delete'](injection);
}

function setLoginParam(name: string, value: unknown) {
  if (value === undefined) {
    loginParams.delete(name);
  } else {
    loginParams.set(name, value);
  }
}

</script>