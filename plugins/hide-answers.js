/**
 * remark 外掛：把「Q：…」換行「A：…」的段落排成問答，答案先模糊，滑鼠移上去或點一下才看得到。
 *
 * 只處理 frontmatter 有 `hide_answers: true` 的文章，內文照常寫純文字就好：
 *
 *   Q：要用什麼把貓趕走？
 *   A：斯斯，因為趕貓用斯斯。
 *
 * 內容剛好是「沒有冷笑話。」的段落會加上 qa-none，顯示成淡色小字。
 * 樣式在 src/css/custom.css 的「問答」一節。
 */
const ANSWER = /\n\s*A：\s*/;

const element = (hName, className, children, props = {}) => ({
  type: 'paragraph',
  data: {hName, hProperties: {className: [className], ...props}},
  children,
});

const line = (label, className, children, props) =>
  element(
    'p',
    className,
    [element('span', 'qa-label', [{type: 'text', value: `${label}：`}]), element('span', 'qa-text', children)],
    props,
  );

function toQa(paragraph) {
  const {children} = paragraph;
  const first = children[0];
  if (first?.type !== 'text' || !first.value.startsWith('Q：')) return null;
  const at = children.findIndex((c) => c.type === 'text' && ANSWER.test(c.value));
  if (at === -1) return null;

  const [before, after] = children[at].value.split(ANSWER, 2);
  const question = [...children.slice(0, at), {type: 'text', value: before}];
  question[0] = {...question[0], value: question[0].value.replace(/^Q：\s*/, '')};
  const answer = [{type: 'text', value: after}, ...children.slice(at + 1)];

  return element('div', 'qa', [
    line('Q', 'qa-q', question),
    // tabIndex：手機點一下、鍵盤 Tab 到時靠 :focus 顯示答案
    line('A', 'qa-a', answer, {tabIndex: 0}),
  ]);
}

function remarkHideAnswers() {
  return (tree, file) => {
    if (!file.data.frontMatter?.hide_answers) return;
    tree.children = tree.children.map((node) => {
      if (node.type !== 'paragraph') return node;
      if (node.children.length === 1 && node.children[0].value === '沒有冷笑話。') {
        return element('p', 'qa-none', node.children);
      }
      return toQa(node) ?? node;
    });
  };
}

module.exports = {remarkHideAnswers};
