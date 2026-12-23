#include "gtest/gtest.h"
#include "node.h"
#include "node_test_fixture.h"
#include "string_bytes.h"
#include "util-inl.h"

#include <string>
#include <vector>

using node::MaybeStackBuffer;
using node::StringBytes;
using node::Utf8Value;
using v8::HandleScope;
using v8::Local;
using v8::Maybe;
using v8::NewStringType;
using v8::String;

class StringBytesTest : public EnvironmentTestFixture {};

// Data "Hello, ÆÊÎÖÿ"
static const char latin1_data[] = "Hello, \xC6\xCA\xCE\xD6\xFF";
static const char utf8_data[] = "Hello, ÆÊÎÖÿ";

TEST_F(StringBytesTest, WriteLatin1WithOneByteString) {
  const HandleScope handle_scope(isolate_);
  const Argv argv;
  Env env_{handle_scope, argv};

  Local<String> one_byte_str =
      String::NewFromOneByte(isolate_,
                             reinterpret_cast<const uint8_t*>(latin1_data))
          .ToLocalChecked();

  Maybe<size_t> size_maybe =
      StringBytes::StorageSize(isolate_, one_byte_str, node::LATIN1);

  ASSERT_TRUE(size_maybe.IsJust());
  size_t size = size_maybe.FromJust();
  ASSERT_EQ(size, 12u);

  MaybeStackBuffer<char> buf;
  size_t written = StringBytes::Write(
      isolate_, buf.out(), buf.capacity(), one_byte_str, node::LATIN1);
  ASSERT_EQ(written, 12u);

  // Null-terminate the buffer and compare the contents.
  buf.SetLength(13);
  buf[12] = '\0';
  ASSERT_STREQ(latin1_data, buf.out());
}

TEST_F(StringBytesTest, WriteLatin1WithUtf8String) {
  const HandleScope handle_scope(isolate_);
  const Argv argv;
  Env env_{handle_scope, argv};

  Local<String> utf8_str =
      String::NewFromUtf8(isolate_, utf8_data).ToLocalChecked();

  Maybe<size_t> size_maybe =
      StringBytes::StorageSize(isolate_, utf8_str, node::LATIN1);

  ASSERT_TRUE(size_maybe.IsJust());
  size_t size = size_maybe.FromJust();
  ASSERT_EQ(size, 12u);

  MaybeStackBuffer<char> buf;
  size_t written = StringBytes::Write(
      isolate_, buf.out(), buf.capacity(), utf8_str, node::LATIN1);
  ASSERT_EQ(written, 12u);

  // Null-terminate the buffer and compare the contents.
  buf.SetLength(13);
  buf[12] = '\0';
  ASSERT_STREQ(latin1_data, buf.out());
}

// Verify that StringBytes::Write converts two-byte characters to one-byte
// characters, even if there is no valid one-byte representation.
TEST_F(StringBytesTest, WriteLatin1WithInvalidChar) {
  const HandleScope handle_scope(isolate_);
  const Argv argv;
  Env env_{handle_scope, argv};

  Local<String> utf8_str =
      String::NewFromUtf8(isolate_, "Hello, 世界").ToLocalChecked();

  Maybe<size_t> size_maybe =
      StringBytes::StorageSize(isolate_, utf8_str, node::LATIN1);

  ASSERT_TRUE(size_maybe.IsJust());
  size_t size = size_maybe.FromJust();
  ASSERT_EQ(size, 9u);

  MaybeStackBuffer<char> buf;
  size_t written = StringBytes::Write(
      isolate_, buf.out(), buf.capacity(), utf8_str, node::LATIN1);
  ASSERT_EQ(written, 9u);

  // Null-terminate the buffer and compare the contents.
  buf.SetLength(10);
  buf[9] = '\0';
  ASSERT_STREQ("Hello, \x16\x4C", buf.out());
}

// The strings below do not fit in the stack storage of a MaybeStackBuffer, so
// converting them has to allocate.
TEST_F(StringBytesTest, Utf8ValueLargeOneByteString) {
  const HandleScope handle_scope(isolate_);
  const Argv argv;
  Env env_{handle_scope, argv};

  const std::vector<uint8_t> input(5000, 0xE9);
  std::string expected;
  for (size_t i = 0; i < input.size(); i++) expected += "\xC3\xA9";

  Local<String> str = String::NewFromOneByte(isolate_,
                                             input.data(),
                                             NewStringType::kNormal,
                                             static_cast<int>(input.size()))
                          .ToLocalChecked();
  Utf8Value value(isolate_, str);
  EXPECT_EQ(value.ToStringView(), expected);
  EXPECT_EQ(value.out()[value.length()], '\0');
}

TEST_F(StringBytesTest, LargeTwoByteString) {
  const HandleScope handle_scope(isolate_);
  const Argv argv;
  Env env_{handle_scope, argv};

  for (const bool lone_surrogate : {false, true}) {
    std::vector<uint16_t> input(5000, 0x20AC);
    std::string expected;
    for (size_t i = 0; i < input.size(); i++) expected += "\xE2\x82\xAC";
    if (lone_surrogate) {
      input.push_back(0xD800);
      expected += "\xEF\xBF\xBD";
    }

    Local<String> str = String::NewFromTwoByte(isolate_,
                                               input.data(),
                                               NewStringType::kNormal,
                                               static_cast<int>(input.size()))
                            .ToLocalChecked();
    Utf8Value value(isolate_, str);
    EXPECT_EQ(value.ToStringView(), expected);
    EXPECT_EQ(value.out()[value.length()], '\0');

    std::string written(input.size() * 3, '\0');
    written.resize(StringBytes::Write(
        isolate_, written.data(), written.size(), str, node::UTF8));
    EXPECT_EQ(written, expected);
  }
}
