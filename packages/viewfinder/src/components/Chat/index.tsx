import React, { useState, KeyboardEvent, useRef, useEffect } from "react";
import { Box, Stack, TextField, Button, InputAdornment } from "@mui/material";
import { Mic as MicIcon, Send as SendIcon } from "@mui/icons-material";
import { observer } from "mobx-react";
import UserMessage from "./UserMessage";
import AssistantMessage from "./AssistantMessage";
import ProgressSteps from "./ProgressSteps";

export type { EnvironmentActivity, Message, ProgressStep } from "./types";
import type {
  EnvironmentActivity as Activity,
  Message,
  ProgressStep,
} from "./types";
import EnvironmentActivityView from "./EnvironmentActivity";

interface ChatProps {
  messages: Message[];
  onSubmit: (message: string) => void;
  progress?: ProgressStep[];
  thinking?: boolean;
  /** Changes the agent made to the environment on its own initiative (#995). */
  environmentActivity?: Activity[];
}

const Chat = observer(
  ({
    messages,
    onSubmit,
    progress = [],
    thinking = false,
    environmentActivity = [],
  }: ChatProps) => {
    const [inputValue, setInputValue] = useState("");
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
      scrollToBottom();
    }, [messages]); // Scroll when messages change

    const handleSubmit = () => {
      if (!inputValue.trim()) return;
      onSubmit(inputValue.trim());
      setInputValue("");
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      console.log("Key pressed:", event.key);
      if (event.key === "Enter") {
        // Allow Ctrl+Enter for new line
        if (event.ctrlKey) {
          console.log("Ctrl+Enter pressed");
          setInputValue(inputValue + "\n");
          return;
        }
        // Prevent default Enter behavior and submit
        event.preventDefault();
        handleSubmit();
      }
    };

    return (
      <Box
        sx={{
          display: "flex",
          height: "100%",
          width: "100%",
          flexDirection: "column",
        }}
      >
        <Box
          sx={{
            flex: 1,
            overflowY: "auto",
            bgcolor: "background.paper",
            p: 2,
            borderRadius: 2,
            fontSize: { xs: "0.875rem", sm: "1rem" },
            lineHeight: { xs: 1.5, sm: 1.75 },
          }}
        >
          <Stack spacing={2}>
            {messages.map((message, index) =>
              message.role === "user" ? (
                <UserMessage key={index} content={message.content} />
              ) : (
                <React.Fragment key={index}>
                  {/* Above the answer, because the work happened before it. */}
                  {message.steps?.length ? (
                    <ProgressSteps steps={message.steps} thinking={false} />
                  ) : null}
                  <AssistantMessage content={message.content} />
                </React.Fragment>
              ),
            )}
            {/* The turn in flight, which has no answer to sit above yet. When one
              arrives these move onto it and this clears, so the block does not
              jump — it is already in the right place. */}
            <ProgressSteps steps={progress} thinking={thinking} />
            {/* Below the turn, because an environment change outlives the turn
              that caused it — and may arrive with no turn in flight at all. */}
            <EnvironmentActivityView activity={environmentActivity} />
            <div ref={messagesEndRef} />
          </Stack>
        </Box>

        <Box sx={{ mt: 2, p: 2 }}>
          <Stack direction="row" spacing={1} alignItems="flex-start">
            <TextField
              fullWidth
              multiline
              minRows={2}
              maxRows={6}
              placeholder="Enter your prompt"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start" sx={{ mt: 1.5 }}>
                    <MicIcon />
                  </InputAdornment>
                ),
              }}
              sx={{
                "& .MuiInputBase-root": {
                  alignItems: "flex-start",
                  padding: 1,
                },
              }}
            />
            <Button
              variant="contained"
              endIcon={<SendIcon />}
              sx={{ py: 2 }}
              onClick={handleSubmit}
              disabled={!inputValue.trim()}
            >
              Send
            </Button>
          </Stack>
        </Box>
      </Box>
    );
  },
);

export default Chat;
