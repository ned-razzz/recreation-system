```mermaid
flowchart LR
    subgraph participant_hw["참가자 스마트폰"]
        subgraph participant_browser["브라우저"]
            participant_gui["user_gui"]
        end
    end

    subgraph operator_hw["운영자용 PC"]
        subgraph operator_browser["브라우저"]
            presentation_ppt["recreation_ppt"]
            recreation_system["recreation_service"]
            operator_gui["operator_gui"]
        end
    end

    participant_gui <-->|HTTP| recreation_system
    operator_gui <-->|HTTP| recreation_system
    recreation_system <-->|HTTP| presentation_ppt
```
