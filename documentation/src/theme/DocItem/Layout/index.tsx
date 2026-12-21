import React, {type ReactNode} from 'react';
import Layout from '@theme-original/DocItem/Layout';
import type LayoutType from '@theme/DocItem/Layout';
import type {WrapperProps} from '@docusaurus/types';
import Head from '@docusaurus/Head';
import {useDoc} from '@docusaurus/plugin-content-docs/client';

type Props = WrapperProps<typeof LayoutType>;

export default function LayoutWrapper(props: Props): ReactNode {
  const {metadata} = useDoc();

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: metadata.title,
    description: metadata.description,
    url: `https://adminforth.dev${metadata.permalink}`,
    dateModified: metadata.lastUpdatedAt
    ? new Date(metadata.lastUpdatedAt).toISOString()
    : undefined,
  };

  // docusaurus-plugin-llms writes a .md copy of every doc but the API ones (ignoreFiles: ['api/**'])
  const markdownUrl = metadata.id.startsWith('api/') ? undefined : `${metadata.permalink.replace(/\/$/, '')}.md`;

  return (
    <>
      <Head>
        <script type="application/ld+json">{JSON.stringify(schema)}</script>
        <meta name="twitter:title" content={metadata.title} />
        <meta name="twitter:description" content={metadata.description} />
        {markdownUrl && <link rel="alternate" type="text/markdown" href={markdownUrl} />}
      </Head>
      <Layout {...props} />
    </>
  );
}
