// ===========================================================================
// react-native-pager-view — WEB SHIM
//
// Served in place of the real package on web only (see metro.config.js).
// The real package imports react-native internals that don't exist in a
// browser, which is what was killing the whole web bundle.
//
// This is a horizontal paging ScrollView with the same surface the app
// uses: a `setPage` / `setPageWithoutAnimation` ref, plus `onPageSelected`
// and `onPageScroll` callbacks shaped like the native ones.
// Android and iOS never see this file.
// ===========================================================================
import React, { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ScrollView, View } from "react-native";

const PagerView = forwardRef(function PagerViewWeb(
  {
    children,
    initialPage = 0,
    onPageSelected,
    onPageScroll,
    scrollEnabled = true,
    style,
    ...rest
  },
  ref
) {
  const scrollRef = useRef(null);
  const [width, setWidth] = useState(0);
  const didInit = useRef(false);

  const pages = React.Children.toArray(children);

  const scrollToPage = (index, animated) => {
    if (!width) return;
    const i = Math.max(0, Math.min(pages.length - 1, index));
    scrollRef.current?.scrollTo({ x: i * width, y: 0, animated });
  };

  useImperativeHandle(
    ref,
    () => ({
      setPage: (i) => scrollToPage(i, true),
      setPageWithoutAnimation: (i) => scrollToPage(i, false),
      setScrollEnabled: () => {},
    }),
    [width, pages.length]
  );

  const handleLayout = (e) => {
    const w = e.nativeEvent.layout.width;
    setWidth(w);
    if (!didInit.current && w && initialPage) {
      didInit.current = true;
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ x: initialPage * w, y: 0, animated: false })
      );
    }
  };

  const handleScroll = (e) => {
    if (!width) return;
    const x = e.nativeEvent.contentOffset.x;
    const position = Math.floor(x / width);
    const offset = x / width - position;
    onPageScroll?.({ nativeEvent: { position, offset } });
  };

  const handleMomentumEnd = (e) => {
    if (!width) return;
    const position = Math.round(e.nativeEvent.contentOffset.x / width);
    onPageSelected?.({ nativeEvent: { position } });
  };

  return (
    <ScrollView
      {...rest}
      ref={scrollRef}
      style={[{ flex: 1 }, style]}
      horizontal
      pagingEnabled
      scrollEnabled={scrollEnabled}
      showsHorizontalScrollIndicator={false}
      onLayout={handleLayout}
      onScroll={handleScroll}
      onMomentumScrollEnd={handleMomentumEnd}
      scrollEventThrottle={16}
    >
      {pages.map((child, i) => (
        <View key={i} style={{ width: width || "100%" }}>
          {child}
        </View>
      ))}
    </ScrollView>
  );
});

export default PagerView;
export { PagerView };
