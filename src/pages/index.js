import React, { useState, useEffect } from 'react';
import Layout from '@theme/Layout';
import ChristmasGarland, { ChristmasSpacer, useChristmasSeason } from '@site/src/components/ChristmasGarland';
import StackGame from '@site/src/components/StackGame';

export default function Home() {
  // 聖誕季（12/1～1/6，開關在 src/config/home.json）：改成掛在聖誕掛飾下面的英文歡迎字（不用打字機效果、不加顏文字）
  const christmas = useChristmasSeason();

  // 打字機動畫 State
  const [typedTitle, setTypedTitle] = useState('');
  const fullTitle = " ▼・ᴥ・▼ 歡迎來到 Shuo-Jen 的部落格 ▼・ᴥ・▼ ";

  useEffect(() => {
    let i = 0;
    const typingInterval = setInterval(() => {
      if (i <= fullTitle.length) {
        setTypedTitle(fullTitle.substring(0, i));
        i++;
      } else {
        clearInterval(typingInterval);
      }
    }, 80);

    return () => clearInterval(typingInterval);
  }, []);

  const title = (
    <div className="gallery-title">
      {typedTitle}
      <span className="typewriter-cursor"></span>
    </div>
  );

  return (
    <Layout description="Shuo-jen 的個人部落格">
      <style dangerouslySetInnerHTML={{__html: `
          .gallery-wrapper {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            min-height: calc(100vh - 60px);
            width: 100%;
            padding: 40px 20px;
            box-sizing: border-box;
            overflow: hidden;
          }
          
          .gallery-sidebar {
            width: 100%;
            max-width: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            text-align: center;
            margin-bottom: 30px;
            box-sizing: border-box;
          }
          
          .gallery-title {
            font-size: clamp(1.2rem, 2.5vw, 1.6rem);
            font-weight: 500;
            font-family: "Huninn", var(--ifm-font-family-base); 
            line-height: 1.5;
            color: var(--ifm-font-color-base);
            margin: 0;
            white-space: nowrap; 
            display: inline-block;
          }

          .typewriter-cursor {
            display: inline-block;
            width: 8px;
            height: 1.1em;
            background-color: var(--ifm-font-color-base);
            vertical-align: text-bottom;
            margin-left: 4px;
            animation: blink 1s step-end infinite;
          }

          @keyframes blink {
            0%, 100% { opacity: 1; }
            50% { opacity: 0; }
          }

          @media (max-width: 768px) {
            .gallery-wrapper {
              padding: 20px 8px;
              min-height: calc(100vh - 60px);
            }
            .gallery-sidebar {
              margin-bottom: 20px;
              padding: 0 4px;
            }
            .gallery-title {
              font-size: clamp(0.75rem, 4.2vw, 1.2rem);
              white-space: nowrap;
            }
          }
        `}} />

      <main className="gallery-wrapper">
        {christmas ? (
          <ChristmasGarland title="welcome to shuo-jen’s blog" />
        ) : (
          <div className="gallery-sidebar">{title}</div>
        )}

        <StackGame />

        {christmas && <ChristmasSpacer />}
      </main>
    </Layout>
  );
}