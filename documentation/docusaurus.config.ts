import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';


const config: Config = {
  title: 'Agent-first open-source admin panel framework',
  tagline: 'A back-office framework for developers who build with agents, and admins who work with agents inside the panel.',
  favicon: 'img/favicon.png',

  // Set the production url of your site here
  url: 'https://adminforth.dev',
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: '/',

  trailingSlash: true,

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: 'devforth', // Usually your GitHub org/user name.
  projectName: 'devforth.github.io', // Usually your repo name.

  onBrokenLinks: 'throw',
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: 'warn',
    },
  },

  stylesheets: [
    {
      href: 'https://fonts.googleapis.com/css2?family=Familjen+Grotesk:wght@500;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap',
      type: 'text/css',
    },
  ],

  scripts: [
    {
      src: '/scripts/adminforth.js',
    },
    {
      src: '/scripts/tluma-config.js',
    },
    {
      src: 'https://tluma.ai/widget.js',
      async: true,
    },
  ],

  headTags: [
    { tagName: 'link', attributes: { rel: 'describedby', type: 'text/plain', href: '/llms.txt' } },
    {
      tagName: 'script',
      attributes: {},
      innerHTML: `!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f)}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"JVPkpm1E1CnmBZAPBM3hoe"});`,
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'application-name',
        content: 'AdminForth',
      },
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'robots',
        content: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
      },
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'googlebot',
        content: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
      },
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'keywords',
        content: 'agent-first admin panel framework, open-source admin panel, agentic back office, tailwind admin framework, vue typescript admin panel, internal admin agent',
      },
    },
    {
      tagName: 'link',
      attributes: {
        rel: 'image_src',
        href: 'https://adminforth.dev/img/adminforth_screenshot.png',
      },
    },
    {
      tagName: 'script',
      attributes: {
        type: 'application/ld+json',
      },
      innerHTML: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "AdminForth",
        "url": "https://adminforth.dev",
        "description": "Agent-first open-source admin panel framework. Build robust and powerful agentic back-office panels for your projects while maintaining full control over the code.",
        "keywords": "backoffice, vue backoffice, agent-first admin panel framework, open-source admin panel, agentic back office, tailwind admin framework, vue typescript admin panel, internal admin agent",
      }),
    }
  ],

  // Even if you don't use internationalization, you can use this field to set
  // useful metadata like html lang. For example, if your site is Chinese, you
  // may want to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarCollapsible: true,
          sidebarCollapsed: false,
          sidebarPath: './sidebars.ts',
          showLastUpdateTime: true,
          // Please change this to your repo.
          // Remove this to remove the "edit this page" links.
          // editUrl:
          //   'https://github.com/facebook/docusaurus/tree/main/packages/create-docusaurus/templates/shared/',
        },
        blog: {
           showReadingTime: true,
        //   // Please change this to your repo.
        //   // Remove this to remove the "edit this page" links.
        //   // editUrl:
        //   //   'https://github.com/facebook/docusaurus/tree/main/packages/create-docusaurus/templates/shared/',
        },
        theme: {
          customCss: './src/css/custom.css',
        },
        gtag: { 
          trackingID: 'G-7K99Q2BH04',
          anonymizeIP: true,
        }
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    [
      "docusaurus-plugin-typedoc",
      {
        entryPoints: [
          "../adminforth/types/Back.ts",
          "../adminforth/types/Common.ts",
          "../adminforth/types/FrontendAPI.ts",
       //   "../plugins/**/types.ts",
        ],
        // explicit, otherwise TypeDoc takes the first tsconfig.json found up from the cwd
        tsconfig: "../adminforth/tsconfig.json",
        plugin: ["./typedoc-plugin.mjs"],
        readme: "none",
        indexFormat: "table",
        disableSources: true,
        sidebar: { pretty: true },
        textContentMappings: {
          "title.indexPage": "TypeDoc API",
          "title.memberPage": "{name}",
        },
        useCustomAnchors: true,
        parametersFormat: "table",
        enumMembersFormat: "list",
      },
    ],
    [
      'docusaurus-plugin-llms',
      {
        generateMarkdownFiles: true,
        ignoreFiles: ['api/**'],
      },
    ],
    // [
    //   '@docusaurus/plugin-sitemap',
    //   {
    //     id: 'default',
    //     changefreq: 'daily',
    //     priority: 0.5,
    //     trailingSlash: true,
    //   },
    // ],
  ],

  themeConfig: {
    image: "img/og.jpg",
    algolia: {
        appId: 'VSIPOF54AV',  // The application ID provided by Algolia
        apiKey: '1421d8647ca2005358fdd01a9ceb3565',  // Public API key: it is safe to commit it
        indexName: 'adminforth',
    },
    // Replace with your project's social card
    // image: 'img/docusaurus-social-card.jpg',
    navbar: {
        title: 'AdminForth',
        logo: {
          alt: 'AdminForth Logo',
          src: 'img/logo.svg',
        },
      items: [
        {
          type: 'search',
          position: 'right',
        },
        {
          type: 'docSidebar',
          sidebarId: 'tutorialSidebar',
          position: 'left',
          label: 'Tutorial',
        },
        {
          type: 'docSidebar',
          sidebarId: 'apiSidebar',
          position: 'left',
          label: 'API',
        },
        { to: '/blog', label: 'Blog', position: 'left'},
        { to: '/business/', label: 'For business', position: 'left'},
        {
          href: 'https://demo.adminforth.dev/',
          label: 'Live Demo',
          position: 'right',
        },
        {
          href: 'https://github.com/devforth/adminforth',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            {
              label: 'Tutorial',
              to: '/docs/tutorial/gettingStarted',
            },
            {
              label: 'Live Demo',
              to: 'https://demo.adminforth.dev/',
            },
            {
              label: 'API',
              to: '/docs/api',
            },
            {
              label: 'Blog Archive',
              to: '/blog/archive/',
            },
            {
              label: 'Find anything',
              to: '/search/'
            }
          ],
        },
        // {
        //   title: 'Community',
        //   items: [
        //     {
        //       label: 'Stack Overflow',
        //       href: 'https://stackoverflow.com/questions/tagged/docusaurus',
        //     },
        //     {
        //       label: 'Discord',
        //       href: 'https://discordapp.com/invite/docusaurus',
        //     },
        //     {
        //       label: 'Twitter',
        //       href: 'https://twitter.com/docusaurus',
        //     },
        //   ],
        // },
        {
          title: 'More',
          items: [
            // {
            //   label: 'Blog',
            //   to: '/blog',
            // },
            {
              label: 'DevForth.io',
              href: 'https://devforth.io',
            },
            {
              label: 'We can develop admin panel for your project',
              href: 'https://devforth.io/contact',
            },
            {
              label: 'GitHub',
              href: 'https://github.com/devforth/adminforth',
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Devforth sp. z o.o.`,
    },
    prism: {
      magicComments: [
        {
          className: 'code-block-diff-add-line',
          line: 'diff-add'
        },
        {
          className: 'code-block-diff-remove-line',
          line: 'diff-remove'
        }
      ],
      theme: prismThemes.okaidia,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['docker', 'bash', 'diff'],

    },
    docs: {
      sidebar: {
        autoCollapseCategories: false,
        
      },
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
